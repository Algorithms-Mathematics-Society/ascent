// Isolated organizer-list lifecycle regression; no real backend or email provider.
const { build } = require('esbuild');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const http = require('node:http');
const assert = require('node:assert/strict');
const rootPath = require('node:path').resolve(__dirname, '../..');
const fixture = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import OrganizerPreview from '${rootPath}/src/components/certificates/OrganizerPreview';
const root = createRoot(document.getElementById('root'));
window.closePreview = () => root.unmount();
root.render(<OrganizerPreview name="Test Organizer" onAccessRevoked={status=>{window.revoked=status;root.unmount();}} />);
`;
(async()=>{
 const bundle=await build({stdin:{contents:fixture,resolveDir:rootPath,loader:'tsx'},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'stub-next-link',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export default function Link(){return null}'}));}}]});
 let mode='retry',requests=0,downloads=0,pending;
 const assets=[
  {id:'ascent-2026-r2-001-abcdef123456',name:'First Person',rank:1,tier:'finalist',kind:'certificate',filename:'first.png',team:'Team'},
  {id:'ascent-2026-card-002-abcdef123456',name:'Second Person',rank:2,tier:'finalist',kind:'finalist_card',filename:'second.png',team:'Team'},
 ];
 const server=http.createServer((req,res)=>{
  if(req.url==='/api/certificates/preview'){
   requests++;res.setHeader('Content-Type','application/json');
   if(mode==='cancel'){pending=res;return;}
   res.statusCode=mode==='revoked'?403:mode==='expired'?401:requests===1?503:200;
   res.end(JSON.stringify(res.statusCode===200?{assets}:{error:'unavailable'}));return;
  }
  if(req.url.startsWith('/api/certificates/download')){downloads++;res.end();return;}
  res.setHeader('Content-Type',req.url==='/bundle.js'?'application/javascript':'text/html');
  res.end(req.url==='/bundle.js'?bundle.outputFiles[0].text:'<div id="root"></div><script src="/bundle.js"></script>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  for(mode of ['retry','revoked','expired','cancel']){
   requests=0;downloads=0;pending=undefined;
   const page=await browser.newPage();page.setDefaultTimeout(5000);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`http://127.0.0.1:${server.address().port}`);
   if(mode==='retry'){
    await page.getByRole('button',{name:'Retry preview list'}).click();
    await page.getByRole('link',{name:'Download certificate for First Person',exact:true}).waitFor();
    await page.getByLabel('Search previews').fill('second');
    assert.equal(await page.getByRole('link',{name:'Download certificate for First Person',exact:true}).count(),0);
    const action=page.getByRole('link',{name:'Download finalist card for Second Person',exact:true});
    await action.waitFor();assert.equal(await action.getAttribute('download'),null);
    assert.equal(await page.locator('img').count(),0);assert.equal(downloads,0);
    await page.getByLabel('Search previews').fill('missing');
    await page.getByText('No participant names match your search.',{exact:true}).waitFor();
    assert.equal(requests,2,'Search must use loaded metadata, without refetching');
   }else if(mode==='cancel'){
    await page.getByText('Loading preview files…',{exact:true}).waitFor();
    await page.evaluate(()=>window.closePreview());
    pending.end(JSON.stringify({assets}));
    await page.waitForTimeout(100);
    assert.equal(await page.getByRole('link').count(),0);assert.equal(downloads,0);
   }else{
    await page.waitForFunction(()=>window.revoked);
    assert.equal(await page.evaluate(()=>window.revoked),mode==='expired'?401:403);
    assert.equal(await page.getByRole('link').count(),0);
   }
   assert.deepEqual(errors,[]);await page.close();console.log('PASS: organizer preview '+mode);
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
