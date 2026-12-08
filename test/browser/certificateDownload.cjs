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
root.render(<CertificateReady summary={{name:'Test Person',rank:43,tier:'round2',verificationCode:'TEST-CODE',verifyUrl:'/verify/TEST-CODE',filename:'test-certificate.png',issuedOn:'9 December 2026'}} image={job} onAnnounce={message=>{window.lastAnnouncement=message}} />);
`;
(async () => {
  const bundle = await build({stdin:{contents:fixture,resolveDir:rootPath,loader:'tsx'},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'stub-next-link',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export default function Link(){return null}'}));}}]});
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
  let serverDownloads = 0;
  const server = http.createServer((req,res) => {if(req.url.startsWith('/api/certificates/download')){serverDownloads++;res.setHeader('Content-Type','image/png');res.setHeader('Content-Disposition','attachment; filename="test-certificate.png"');res.end(png);return;}res.setHeader('Content-Type',req.url === '/bundle.js' ? 'application/javascript' : 'text/html');res.end(req.url === '/bundle.js' ? bundle.outputFiles[0].text : '<div id="root"></div><script src="/bundle.js"></script>');});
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
      await page.waitForFunction(()=>document.querySelector('a[download]'));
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
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
