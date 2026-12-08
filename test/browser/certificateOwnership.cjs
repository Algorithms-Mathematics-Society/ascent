// Two real portal tabs sharing one cookie jar. Only email delivery and Turnstile are stubbed.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const {createHash,createHmac}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8187');
assert.equal(process.env.FIREBASE_PROJECT_ID,'demo-ascent-browser');
const base='http://127.0.0.1:3100';
const app=initializeApp({projectId:'demo-ascent-browser'},'ownership-browser'),db=getFirestore(app);
const hash=x=>createHash('sha256').update(x).digest('hex');
const key=createHmac('sha256','browser-regression-only-secret-at-least-32-chars').update('ascent-certificate-portal-v1').digest();
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=','base64');
const run=Date.now(),owned=[];
const people=['Alpha','Beta'].map((name,i)=>({name:`Ownership ${name}`,email:`ownership-${run}-${i}@example.test`,rank:12+i,code:i?'BBBB-BBBB':'AAAA-AAAA',bytes:Buffer.concat([png,Buffer.from(`${run}-${name}`)])}));
async function put(collection,id,data){const ref=db.collection(collection).doc(id);owned.push(ref);await ref.set(data);}
async function seed(p){p.hash=hash(p.email);for(const kind of ['r2','card']){const id=`ascent-2026-${kind}-${String(p.rank).padStart(3,'0')}-${hash(p.bytes).slice(0,12)}`;await put(kind==='r2'?'round2_certificate_recipients':'finalist_card_recipients',p.hash,{edition:'ascent-2026',round:2,tier:'finalist',rank:p.rank,name:p.name,team:'Test Team',verification_code:p.code,file_id:id,file_bytes:p.bytes.length,file_sha256:hash(p.bytes),chunk_count:1,content_type:'image/png',...(kind==='card'?{asset_type:'finalist_card'}:{})});await put('certificate_file_chunks',`${id}_0`,{file_id:id,index:0,data:p.bytes});}await put('certificate_codes',p.hash,{code_hash:createHmac('sha256',key).update(`${p.hash}:123456`).digest('hex'),expires_at:Date.now()+600000,attempts:0,created_at:Date.now()});}
async function login(page,p){await page.getByLabel('Registered email',{exact:true}).fill(p.email);await page.getByRole('button',{name:'Email me a code',exact:true}).click();await page.getByLabel('6-digit code',{exact:true}).fill('123456');await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('img[src^="blob:"]')].some(i=>i.complete&&i.naturalWidth>0));}
(async()=>{let browser;try{for(const p of people)await seed(p);browser=await chromium.launch({headless:true,args:['--no-sandbox'],executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||'/usr/bin/google-chrome'});const context=await browser.newContext({acceptDownloads:true});await context.route('https://challenges.cloudflare.com/**',r=>r.fulfill({contentType:'application/javascript',body:'window.turnstile={render:function(e,o){setTimeout(()=>o.callback("test-token"),0);return "test"},remove:function(){}};'}));await context.route('**/api/certificates/code',r=>r.fulfill({status:202,json:{ok:true}}));const a=await context.newPage();await a.goto(`${base}/certificate`);await login(a,people[0]);const oldCard=a.getByRole('link',{name:'Download finalist card (PNG)',exact:true});assert.match(await oldCard.getAttribute('href'),/expected=AAAA-AAAA/);
const b=await context.newPage();await b.goto(`${base}/certificate`);await b.getByRole('button',{name:'Sign out',exact:true}).click();await login(b,people[1]);
// A stale tab cannot receive B's image under A's label, for either participant file type.
for(const cert of ['round2','finalist-card']){const response=await a.evaluate(async cert=>{const r=await fetch(`/api/certificates/download?cert=${cert}&expected=AAAA-AAAA&disposition=inline`);return {status:r.status,type:r.headers.get('content-type')};},cert);assert.equal(response.status,409);assert.match(response.type,/json/);}
// A's already fetched blob stays A's; B's fresh card is exactly B's.
for(const [page,person,label] of [[a,people[0],'Download certificate (PNG)'],[b,people[1],'Download finalist card (PNG)']]){const pending=page.waitForEvent('download');await page.getByRole('link',{name:label,exact:true}).click();const download=await pending;assert.deepEqual(readFileSync(await download.path()),person.bytes);}
const downloads=[];a.on('download',d=>downloads.push(d));const blocked=a.waitForResponse(r=>r.url().includes('cert=finalist-card')&&r.status()===409);await oldCard.click();await blocked;assert.equal(downloads.length,0);
console.log('PASS: two-tab account switch rejects stale certificate/card identities; saved blobs and current-account downloads contain the correct person’s bytes');
}finally{if(browser)await browser.close();for(const ref of owned)await ref.delete();await deleteApp(app);}})().catch(e=>{console.error(e);process.exitCode=1;});
