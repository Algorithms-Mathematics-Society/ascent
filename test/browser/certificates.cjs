// Local production app + isolated emulator. Only Turnstile and email-code delivery
// are stubbed; OTP redemption, cookies, /me, downloads and sign-out use real APIs.
// Build locally with NEXT_PUBLIC_TURNSTILE_SITE_KEY=browser-regression-site-key.
// Server needs the test secret below, FIRESTORE_EMULATOR_HOST=127.0.0.1:8187,
// FIREBASE_PROJECT_ID=demo-ascent-browser and blank RESEND_API_KEY/FROM_EMAIL.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { createHash, createHmac } = require('node:crypto');
const { readFileSync, mkdirSync } = require('node:fs');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const base = process.env.RESULTS_BASE_URL || 'http://127.0.0.1:3100';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8187');
assert.equal(process.env.FIREBASE_PROJECT_ID, 'demo-ascent-browser');
assert.equal(new URL(base).hostname, '127.0.0.1');
const secret = 'browser-regression-only-secret-at-least-32-chars';
const key = createHmac('sha256', secret).update('ascent-certificate-portal-v1').digest();
const hash = value => createHash('sha256').update(value).digest('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=', 'base64');
const cardPng = process.env.FINALIST_CARD_FIXTURE ? readFileSync(process.env.FINALIST_CARD_FIXTURE) : png;
assert.ok(cardPng.length <= 4 * 1024 * 1024);
initializeApp({ projectId: 'demo-ascent-browser' });
const db = getFirestore();
const artifactDir = '/tmp/ascent-certificate-regression';
async function seed(id, { r1, r2, result, finalist, card }) {
 const email = `${id}@example.test`, emailHash = hash(email);
 const name = 'Browser Test Participant';
 for (const round of [1, 2]) {
  if (!(round === 1 ? r1 : r2)) continue;
  const rank = round === 1 ? 7 : finalist ? 12 : 43;
  const fileId = `ascent-2026-r${round}-${String(rank).padStart(3, '0')}-${hash(png).slice(0, 12)}`;
  await db.collection(round === 1 ? 'certificate_recipients' : 'round2_certificate_recipients').doc(emailHash).set({edition:'ascent-2026',round,rank,name,verification_code:'ABCD-EFGH',file_id:fileId,file_bytes:png.length,file_sha256:hash(png),chunk_count:1,content_type:'image/png',...(round===2?{tier:finalist?'finalist':'round2',team:'Test Team'}:{})});
  await db.collection('certificate_file_chunks').doc(`${fileId}_0`).set({file_id:fileId,index:0,data:png});
 }
 if (card) {
  const fileId=`ascent-2026-card-012-${hash(cardPng).slice(0,12)}`;
  await db.collection('finalist_card_recipients').doc(emailHash).set({edition:'ascent-2026',round:2,tier:'finalist',asset_type:'finalist_card',rank:12,name,team:'Test Team',verification_code:'ABCD-EFGH',file_id:fileId,file_bytes:cardPng.length,file_sha256:hash(cardPng),chunk_count:Math.ceil(cardPng.length/1000000),content_type:'image/png'});
  for(let index=0;index<Math.ceil(cardPng.length/1000000);index++) await db.collection('certificate_file_chunks').doc(`${fileId}_${index}`).set({file_id:fileId,index,data:cardPng.subarray(index*1000000,(index+1)*1000000)});
 }
 if (result) await db.collection('round2_results').doc(emailHash).set({edition:'ascent-2026',round:2,rank:finalist?12:43,total:97,name,team:'Test Team',part:2,outcome:'accepted',checks_passed:19,checks_total:19,score:123.45,standing:finalist?'finalist':'participant'});
 await db.collection('certificate_codes').doc(emailHash).set({code_hash:createHmac('sha256',key).update(`${emailHash}:123456`).digest('hex'),expires_at:Date.now()+600000,attempts:0,created_at:Date.now()});
 return {email,emailHash};
}
(async()=>{
 mkdirSync(artifactDir,{recursive:true});
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||'/usr/bin/google-chrome'});
 let checks=0;
 const scenarios=[
  {id:'round1',r1:true}, {id:'result-only',result:true}, {id:'round2-only',r2:true},
  {id:'both',r1:true,r2:true,result:true}, {id:'finalist',r1:true,r2:true,result:true,finalist:true},
  {id:'finalist-card',r1:true,r2:true,result:true,finalist:true,card:true},
  {id:'mobile',r1:true,r2:true,result:true,mobile:true}, {id:'preview-failure',r2:true,fallback:true},
 ];
 try {
 for(const scenario of scenarios){
  const identity=await seed(`${scenario.id}-${Date.now()}`,scenario);
  const context=await browser.newContext({viewport:scenario.mobile?{width:390,height:844}:{width:1440,height:1000},acceptDownloads:true,reducedMotion:'reduce'});
  await context.addInitScript(()=>{window.blobAudit={created:[],revoked:[]};const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);URL.createObjectURL=b=>{const u=create(b);window.blobAudit.created.push(u);return u;};URL.revokeObjectURL=u=>{window.blobAudit.revoked.push(u);return revoke(u);};});
  await context.route('https://challenges.cloudflare.com/**',r=>r.fulfill({contentType:'application/javascript',body:'window.turnstile={render:function(el,o){setTimeout(function(){o.callback("browser-test-token")},0);return "test"},remove:function(){}};'}));
  await context.route('**/api/certificates/code',r=>r.fulfill({status:202,json:{ok:true,message:'Test code available.'}}));
  if(scenario.fallback) await context.route('**/api/certificates/download?disposition=inline&cert=round2*',r=>r.abort('failed'),{times:1});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const downloads=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/api/certificates/download')downloads.push(r.url());});
  try{
   await page.goto(`${base}/certificate`);
   await page.getByLabel('Registered email',{exact:true}).fill(identity.email);
   await page.getByRole('button',{name:'Email me a code',exact:true}).click();
   const input=page.getByLabel('6-digit code',{exact:true});await input.waitFor();
   if(scenario.id==='both'){
    await input.fill('000000');await page.getByText('That code is incorrect or has expired. Request a new one.',{exact:true}).waitFor();
    assert.equal(await input.inputValue(),'');checks++;
   }
   await input.fill('123456');
   await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   const count=Number(!!scenario.r1)+Number(!!scenario.r2);
   assert.equal(await page.getByRole('button',{name:'Sign out',exact:true}).count(),1);
   assert.equal(await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).count(),count);
   assert.equal(await page.locator('h2:focus').count(),1);
   const content=await page.locator('main').innerText();
   if(scenario.result) assert.ok(content.includes('123.45'));
   if(scenario.finalist) assert.ok(content.includes('Sunday 20 December 2026'));
   if(scenario.fallback) await page.getByText('The preview couldn’t load.',{exact:false}).waitFor();
   else await page.waitForFunction(n=>document.querySelectorAll('img[src^="blob:"]').length===n&&[...document.querySelectorAll('img[src^="blob:"]')].every(i=>i.complete&&i.naturalWidth>0),count);
   const buttons=page.getByRole('link',{name:'Download certificate (PNG)',exact:true});
   for(let i=0;i<count;i++){
    const promise=page.waitForEvent('download');await buttons.nth(i).click();const download=await promise;
    const path=await download.path();assert.deepEqual(readFileSync(path),png);
    assert.match(download.suggestedFilename(),/Ascent-26-.*Certificate-Browser-Test-Participant.png/);
   }
   if(scenario.fallback) assert.equal(await buttons.first().getAttribute('href'),'/api/certificates/download?cert=round2&expected=ABCD-EFGH');
   else assert.equal(downloads.length,count,'One PNG transfer shared by preview and download');
   const cardButton=page.getByRole('link',{name:'Download finalist card (PNG)',exact:true});
   assert.equal(await cardButton.count(),scenario.card?1:0);
   assert.equal(downloads.filter(url=>url.includes('cert=finalist-card')).length,0,'Card must never preload');
   if(scenario.card){
    const promise=page.waitForEvent('download');await cardButton.click();const download=await promise;
    assert.deepEqual(readFileSync(await download.path()),cardPng);
    assert.equal(download.suggestedFilename(),'Ascent-26-Finalist-Card-Browser-Test-Participant.png');
   }else{
    const denied=await page.evaluate(async()=> (await fetch('/api/certificates/download?cert=finalist-card&disposition=inline')).status);
    assert.equal(denied,404);
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.screenshot({path:`${artifactDir}/${scenario.id}.png`,fullPage:true});
   if(scenario.id==='both') await context.route('**/api/certificates/me',r=>r.fulfill({status:503,json:{error:'Temporary test outage.'}}),{times:1});
   await page.reload();
   if(scenario.id==='both'){await page.getByRole('button',{name:'Try again',exact:true}).click();checks++;}
   await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   await page.waitForFunction(n=>document.querySelectorAll('img[src^="blob:"]').length===n,count);
   assert.equal(await page.getByRole('link',{name:'Download finalist card (PNG)',exact:true}).count(),scenario.card?1:0);
   const cookies=await context.cookies();const session=cookies.find(c=>c.name==='ascent_certificate_session');
   assert.ok(session?.httpOnly);assert.equal(session.sameSite,'Strict');
   if(scenario.card){
    // A card click after session loss must navigate to sign-in, never save HTML as PNG.
    const unexpectedDownloads=[];
    const capture=download=>unexpectedDownloads.push(download);
    page.on('download',capture);
    await context.clearCookies();
    await page.getByRole('link',{name:'Download finalist card (PNG)',exact:true}).click();
    await page.waitForURL(url=>['127.0.0.1','localhost'].includes(url.hostname)&&url.pathname==='/certificate'&&url.searchParams.get('expired')==='1');
    await page.getByLabel('Registered email',{exact:true}).waitFor();
    assert.equal(unexpectedDownloads.length,0);
    page.off('download',capture);
    await context.addCookies(cookies);await page.goto(`${base}/certificate`);
    await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   }
   await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByLabel('Registered email',{exact:true}).waitFor();
   await page.waitForFunction(()=>window.blobAudit.created.every(u=>window.blobAudit.revoked.includes(u)));
   assert.equal((await context.request.get(`${base}/api/certificates/me`)).status(),401);
   assert.equal((await context.request.get(`${base}/api/certificates/download?cert=round2&disposition=inline`)).status(),401);
   assert.equal((await context.request.get(`${base}/api/certificates/download?cert=finalist-card&disposition=inline`)).status(),401);
   const replay=await context.request.post(`${base}/api/certificates/verify`,{headers:{origin:base},data:{email:identity.email,code:'123456'}});
   assert.equal(replay.status(),401);
   assert.deepEqual(errors,[]);
   checks++;console.log(`PASS: ${scenario.id}: OTP, cards, focus, downloads, reload, sign-out, blob cleanup, replay rejection`);
  }catch(error){await page.screenshot({path:`${artifactDir}/failure-${scenario.id}.png`,fullPage:true}); console.error(await page.locator("main").innerText()); console.error("Page errors",errors); throw error;}finally{await context.close();}
 }
 console.log(`Browser certificate regression: ${checks} scenarios passed.`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
