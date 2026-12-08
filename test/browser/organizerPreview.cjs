// Real local app and Firestore emulator; only Turnstile and code-email delivery are stubbed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { createHash, createHmac, randomBytes } = require('node:crypto');
const { readFileSync, mkdirSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const base = process.env.RESULTS_BASE_URL || 'http://127.0.0.1:3100';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8187');
assert.equal(process.env.FIREBASE_PROJECT_ID, 'demo-ascent-browser');
assert.equal(new URL(base).hostname, '127.0.0.1');
const app = initializeApp({ projectId: 'demo-ascent-browser' }, 'organizer-browser');
const db = getFirestore(app);
const key = createHmac('sha256', 'browser-regression-only-secret-at-least-32-chars').update('ascent-certificate-portal-v1').digest();
const hash = value => createHash('sha256').update(value).digest('hex');
const runId = String(Date.now());
const email = `organizer-${runId}@example.test`, emailHash = hash(email);
const namePrefix = `Preview ${runId}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=', 'base64');
const cardPath = process.env.FINALIST_CARD_FIXTURE || join('finals-email/finalist-cards/png', readdirSync('finals-email/finalist-cards/png').find(name=>name.endsWith('.png')));
const cardPng = readFileSync(cardPath);
const assets = [
 {name:`${namePrefix} Alpha`,rank:29,tier:'finalist',kind:'certificate'},
 {name:`${namePrefix} Alpha`,rank:29,tier:'finalist',kind:'finalist_card'},
 {name:`${namePrefix} Beta`,rank:43,tier:'round2',kind:'certificate'},
].map(asset=>{
 const bytes=Buffer.concat([asset.kind==='finalist_card'?cardPng:png,Buffer.from(asset.name+asset.kind)]);
 assert.ok(bytes.length <= 4*1024*1024);
 const digest=hash(bytes), id=`ascent-2026-${asset.kind==='finalist_card'?'card':'r2'}-${String(asset.rank).padStart(3,'0')}-${digest.slice(0,12)}`;
 return {...asset,id,bytes,doc:{edition:'ascent-2026',round:2,rank:asset.rank,tier:asset.tier,name:asset.name,team:'Browser Team',verification_code:'ABCD-EFGH',file_id:id,file_bytes:bytes.length,file_sha256:digest,chunk_count:Math.ceil(bytes.length/1000000),content_type:'image/png',asset_type:asset.kind,preview_active:true}};
});
const role=db.collection('certificate_organizers').doc(emailHash);
async function seedCode(){await db.collection('certificate_codes').doc(emailHash).set({code_hash:createHmac('sha256',key).update(`${emailHash}:123456`).digest('hex'),expires_at:Date.now()+600000,attempts:0,created_at:Date.now()});}
function sessionToken(hashValue){const body=Buffer.from(JSON.stringify({purpose:'certificate',emailHash:hashValue,expires:Date.now()+1800000,nonce:randomBytes(24).toString('base64url')})).toString('base64url');return `${body}.${createHmac('sha256',key).update(body).digest('base64url')}`;}
(async()=>{
 await role.set({name:'Browser Organizer',enabled:true});await seedCode();
 for(const asset of assets){await db.collection('certificate_preview_assets').doc(asset.id).set(asset.doc);for(let index=0;index<asset.doc.chunk_count;index++)await db.collection('certificate_file_chunks').doc(`${asset.id}_${index}`).set({file_id:asset.id,index,data:asset.bytes.subarray(index*1000000,(index+1)*1000000)});}
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||'/usr/bin/google-chrome'});
 const context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:900},reducedMotion:'reduce'});
 await context.route('https://challenges.cloudflare.com/**',route=>route.fulfill({contentType:'application/javascript',body:'window.turnstile={render:function(el,o){setTimeout(function(){o.callback("browser-test-token")},0);return "test"},remove:function(){}};'}));
 await context.route('**/api/certificates/code',route=>route.fulfill({status:202,json:{ok:true,message:'Test code available.'}}));
 const page=await context.newPage();page.setDefaultTimeout(15000);
 const errors=[],requests=[];page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{if(new URL(request.url()).pathname==='/api/certificates/download')requests.push(request.url());});
 async function login(){await page.getByLabel('Registered email',{exact:true}).fill(email);await page.getByRole('button',{name:'Email me a code',exact:true}).click();await page.getByLabel('6-digit code',{exact:true}).fill('123456');await page.getByRole('heading',{name:'Organizer preview',exact:true}).waitFor();await page.getByLabel('Search previews',{exact:true}).waitFor();}
 try{
  await page.goto(`${base}/certificate`);await login();
  assert.equal(await page.locator('h2:focus').innerText(),'Organizer preview');
  assert.equal(await page.locator('section[aria-labelledby="organizer-preview-heading"] img').count(),0);assert.equal(requests.length,0,'Organizer login must never preload images');
  assert.equal(await page.getByRole('link',{name:'Download certificate (PNG)',exact:true}).count(),0,'No participant certificate may be fabricated');
  const me=await page.evaluate(async()=>{const response=await fetch('/api/certificates/me');return {status:response.status,body:await response.json()};});assert.equal(me.status,200);
  const meBody=me.body;assert.deepEqual(meBody.organizer,{name:'Browser Organizer'});assert.equal(meBody.certificate,null);assert.equal(meBody.round2Certificate,null);
  await page.getByLabel('Search previews').fill(`${namePrefix} Beta`);
  await page.getByRole('link',{name:`Download certificate for ${namePrefix} Beta`,exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:`Download certificate for ${namePrefix} Alpha`,exact:true}).count(),0);
  await page.getByLabel('Search previews').fill(namePrefix);
  for(const asset of assets){const link=page.getByRole('link',{name:`Download ${asset.kind==='finalist_card'?'finalist card':'certificate'} for ${asset.name}`,exact:true});assert.equal(await link.getAttribute('download'),null);const promise=page.waitForEvent('download');await link.click();const download=await promise;assert.equal(await download.failure(),null);assert.deepEqual(readFileSync(await download.path()),asset.bytes);assert.match(download.suggestedFilename(),/^Ascent-26-.*\.png$/);}
  assert.equal(requests.length,3);console.log('PASS: organizer-only OTP, heading focus, search, no preloads and three byte-checked downloads');
  await page.reload();await page.getByLabel('Search previews').waitFor();assert.equal(requests.length,3,'Reload must not preload assets');await page.getByLabel('Search previews').fill(namePrefix);
  const cookies=await context.cookies();assert.ok(cookies.find(cookie=>cookie.name==='ascent_certificate_session')?.httpOnly);
  const outsider=await browser.newContext();await outsider.addCookies([{name:'ascent_certificate_session',value:sessionToken(hash('outsider@example.test')),url:base,httpOnly:true,sameSite:'Strict'}]);assert.equal((await outsider.request.get(`${base}/api/certificates/preview`)).status(),403);assert.equal((await outsider.request.get(`${base}/api/certificates/download?preview=${assets[0].id}&disposition=inline`)).status(),403);await outsider.close();
  await role.update({enabled:false});assert.equal(await page.evaluate(async()=> (await fetch('/api/certificates/preview')).status),403);assert.equal(await page.evaluate(async id=> (await fetch(`/api/certificates/download?preview=${id}&disposition=inline`)).status,assets[0].id),403);await page.reload();await page.getByLabel('Registered email',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Organizer preview',exact:true}).count(),0);console.log('PASS: fresh role revocation and nonorganizer access denied');
  await role.update({enabled:true});await seedCode();await login();await page.getByLabel('Search previews').fill(namePrefix);
  const restoredCookies=await context.cookies();const unexpected=[];const capture=download=>unexpected.push(download);page.on('download',capture);await context.clearCookies();await page.getByRole('link',{name:`Download certificate for ${assets[0].name}`,exact:true}).click();await page.waitForURL(url=>url.pathname==='/certificate'&&url.searchParams.get('expired')==='1');await page.getByLabel('Registered email',{exact:true}).waitFor();assert.equal(unexpected.length,0);page.off('download',capture);console.log('PASS: expired preview click navigates to portal without downloading HTML');
  await context.addCookies(restoredCookies);await page.goto(`${base}/certificate`);await page.getByLabel('Search previews').waitFor();await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByLabel('Registered email',{exact:true}).waitFor();assert.equal((await context.request.get(`${base}/api/certificates/preview`)).status(),401);assert.equal((await context.request.get(`${base}/api/certificates/me`)).status(),401);assert.deepEqual(errors,[]);console.log('PASS: organizer session restoration and sign-out');
 }catch(error){mkdirSync('/tmp/ascent-organizer-regression',{recursive:true});await page.screenshot({path:'/tmp/ascent-organizer-regression/failure.png',fullPage:true});console.error(await page.locator('main').innerText());throw error;}
 finally{await context.close();await browser.close();await role.delete();await db.collection('certificate_codes').doc(emailHash).delete();for(const asset of assets){await db.collection('certificate_preview_assets').doc(asset.id).delete();for(let index=0;index<asset.doc.chunk_count;index++)await db.collection('certificate_file_chunks').doc(`${asset.id}_${index}`).delete();}await deleteApp(app);}
})().catch(error=>{console.error(error);process.exitCode=1;});
