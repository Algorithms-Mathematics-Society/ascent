// Isolated hydrated regression; all certificate responses are mocked locally.
const { build } = require('esbuild');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const http = require('node:http');
const assert = require('node:assert/strict');
const rootPath = require('node:path').resolve(__dirname, '../..');
const fixture = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import CertificateReady from '${rootPath}/src/components/certificates/CertificateReady';
import { startCertificateImage } from '${rootPath}/src/components/certificates/certificateImage';
const job = startCertificateImage({url:'/api/certificates/download?cert=round2'});
const root = createRoot(document.getElementById('root'));
window.cancelCertificate = () => { root.unmount(); job.dispose(); };
window.renderCertificate = (extra = {}) => root.render(<CertificateReady summary={{name:'Test Person',rank:43,tier:'round2',verificationCode:'TEST-CODE',verifyUrl:'/verify/TEST-CODE',filename:'test-certificate.png',issuedOn:'9 December 2026',...extra}} image={job} onAnnounce={message=>{window.lastAnnouncement=message}} />);
window.renderCertificate();
`;
(async () => {
  const bundle = await build({stdin:{contents:fixture,resolveDir:rootPath,loader:'tsx'},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'stub-next-link',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export default function Link(){return null}'}));}}]});
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
  let serverDownloads = 0, finalistDownloads = 0, expired = false;
  const server = http.createServer((req,res) => {if(req.url.startsWith('/api/certificates/download')){serverDownloads++;if(req.url.includes('cert=finalist-card'))finalistDownloads++;if(expired){res.statusCode=303;res.setHeader('Location','/certificate?expired=1');res.end();return;}res.setHeader('Content-Type','image/png');res.setHeader('Content-Disposition','attachment; filename="test-certificate.png"');res.end(png);return;}res.setHeader('Content-Type',req.url === '/bundle.js' ? 'application/javascript' : 'text/html');res.end(req.url === '/bundle.js' ? bundle.outputFiles[0].text : '<div id="root"></div><script src="/bundle.js"></script>');});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH} : {})});
  try {
    for (const scenario of ['ready','failed','cancelled']) {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      let requests=0, pending;
      serverDownloads=0;
      const downloads=[];
      const errors=[];
      page.on('download',download=>downloads.push(download));
      page.on('pageerror',error=>{errors.push(error.message);console.error('BROWSER:',error.message);});
      await page.route('**/api/certificates/download?cert=round2',route=>{
        requests++;
        if(requests === 1) {pending=route;return;}
        return route.fulfill({contentType:'image/png',headers:{'Content-Disposition':'attachment; filename="test-certificate.png"'},body:png});
      });
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).waitFor();
      await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).click();
      const pendingLink=page.getByRole('link',{name:'Preparing certificate…',exact:true});
      await pendingLink.waitFor();
      assert.equal(await pendingLink.getAttribute('aria-busy'),'true');
      await pendingLink.dispatchEvent('click');
      assert.equal(requests,1,'early and repeated clicks must reuse pending transfer');
      if (scenario === 'cancelled') {
        await page.evaluate(()=>window.cancelCertificate());
        await pending.fulfill({contentType:'image/png',body:png});
        await page.waitForTimeout(100);
        assert.equal(downloads.length,0);
        assert.equal(requests,1);
      } else {
        const download=page.waitForEvent('download');
        await pending.fulfill(scenario === 'ready' ? {contentType:'image/png',body:png} : {status:503,body:'unavailable'});
        const result = await download;
        assert.equal(result.suggestedFilename(),'test-certificate.png');
        assert.equal(await result.failure(),null);
        assert.equal(requests + serverDownloads,scenario === 'ready' ? 1 : 2);
        await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).waitFor();
      }
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS: pending certificate download '+scenario);
    }
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).waitFor();
    await page.evaluate(()=>window.renderCertificate({tier:'finalist',finalistCard:{filename:'test-certificate.png'}}));
    const action=page.getByRole('link',{name:'Download finalist card (PNG)',exact:true});
    await action.waitFor();
    await page.waitForTimeout(100);
    assert.equal(finalistDownloads,0,'finalist cards must not be prefetched');
    const cardDownload=page.waitForEvent('download');
    await action.click();
    const card=await cardDownload;
    assert.equal(await card.failure(),null);
    assert.equal(card.suggestedFilename(),'test-certificate.png');
    assert.equal(finalistDownloads,1);
    for (const extra of [
      {tier:'round2',finalistCard:{filename:'card.png'}},
      {tier:undefined,finalistCard:{filename:'card.png'}},
      {tier:'finalist',finalistCard:{filename:5}},
      {tier:'finalist',finalistCard:undefined},
    ]) {
      await page.evaluate(extra=>window.renderCertificate(extra),extra);
      await action.waitFor({state:'detached'});
      assert.equal(finalistDownloads,1);
    }
    await page.close();
    console.log('PASS: finalist card downloads only on click; unavailable, malformed and nonfinalist actions absent');
    // Exercise real native HTTP redirects: a download attribute would save this
    // HTML response as a PNG instead of navigating back to the expired portal.
    for (const scenario of ['card', 'failed-preview', 'pending-preview']) {
      expired=false;
      const expiredPage=await browser.newPage();
      expiredPage.setDefaultTimeout(5000);
      let pendingPreview;
      await expiredPage.route('**/api/certificates/download?cert=round2',route=>{
        if(route.request().resourceType() === 'fetch') {
          if(scenario === 'pending-preview') {pendingPreview=route;return;}
          return route.fulfill({status:503,body:'unavailable'});
        }
        return route.continue();
      });
      const unexpectedDownloads=[];
      expiredPage.on('download',download=>unexpectedDownloads.push(download));
      await expiredPage.goto(`http://127.0.0.1:${server.address().port}`);
      await expiredPage.getByRole('link',{name:'Download certificate (PNG)',exact:true}).waitFor();
      if(scenario === 'card') {
        await expiredPage.evaluate(()=>window.renderCertificate({tier:'finalist',finalistCard:{filename:'card.png'}}));
        await expiredPage.getByRole('link',{name:'Download finalist card (PNG)',exact:true}).waitFor();
      } else if(scenario === 'failed-preview') {
        await expiredPage.getByText('The preview couldn’t load. You can still download your certificate below.',{exact:true}).waitFor();
      }
      expired=true;
      const destination=expiredPage.waitForURL('**/certificate?expired=1');
      await expiredPage.getByRole('link',{name:scenario === 'card'?'Download finalist card (PNG)':'Download certificate (PNG)',exact:true}).click();
      if(scenario === 'pending-preview') {
        await expiredPage.getByRole('link',{name:'Preparing certificate…',exact:true}).waitFor();
        await pendingPreview.fulfill({status:401,body:'expired'});
      }
      await destination;
      assert.equal(unexpectedDownloads.length,0,'Expired redirect must navigate, never save HTML as PNG');
      await expiredPage.close();
      console.log('PASS: expired '+scenario+' navigates to portal without an HTML download');
    }

  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
