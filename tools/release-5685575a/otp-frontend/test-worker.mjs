import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PR8_PLAYWRIGHT).href);

const [priorDir,nextDir]=process.argv.slice(2); assert(priorDir&&nextDir,'Pass the original private PR8 directory and the new candidate directory');
const prior=JSON.parse(fs.readFileSync(priorDir+'.password-binding-receipt.json')),next=JSON.parse(fs.readFileSync(nextDir+'.otp-release.json'));
assert.equal(prior.entrySha256,'c49426d9c2eab01a5bc63bd4d74bebdffb65ef6ca95ed9764bedc8e50529cebe');
assert.equal(next.entrySha,'77bdbf8701190b1bf3ed4765732e00727b295a1158747d40c896ed2886c904f9');
let current=priorDir,connected=true;
const srv=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(!connected){res.destroy();return;}
 const rel=decodeURIComponent(url.pathname).slice(1);
 if(rel.includes('..')){res.writeHead(404).end();return;}
 const name=rel.startsWith('assets/')||rel.startsWith('vendor/')||['sw.js','manifest.json','favicon.ico','index.html'].includes(rel)?rel:'index.html';
 const file=path.resolve(current,name);if(!file.startsWith(path.resolve(current)+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
 const contentType={'.js':'application/javascript','.html':'text/html','.css':'text/css','.json':'application/json'}[path.extname(name)]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':contentType,'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self'"}).end(fs.readFileSync(file));
});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port;
const browser=await chromium.launch({executablePath:process.env.PR8_CHROME,headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1']});
const ctx=await browser.newContext({serviceWorkers:'allow'}),page=await ctx.newPage();
const mainScript=()=>page.evaluate(()=>new URL(document.querySelector('script[type=module][src]').src).pathname.slice(1));
try {
 await page.goto(origin+'/login');assert.equal(await mainScript(),prior.entry);
 await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});await navigator.serviceWorker.ready;});
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await page.waitForFunction(t=>caches.has('nu-dental-gate-'+t),prior.tag);
 current=nextDir;
 await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
 const newTag='efa26e5dc37fde1c';await page.waitForFunction(async t=>(await caches.keys()).length===1&&(await caches.keys())[0]==='nu-dental-gate-'+t,newTag);
 assert.equal(await mainScript(),prior.entry);
 await page.reload({waitUntil:'load'});assert.equal(await mainScript(),next.entry);
 await page.waitForFunction(async ({e,t})=>{const c=await caches.open('nu-dental-gate-'+t);return !!await c.match('/'+e);},{e:next.entry,t:newTag});
 connected=false;await page.reload({waitUntil:'domcontentloaded'});assert.equal(await mainScript(),next.entry);
 const noSession=await page.evaluate(()=>!localStorage.getItem('sb-siwtadgdqtvxoztnxzhx-auth-token'));assert(noSession);
 console.log(JSON.stringify({pass:true,scope:'anonymous loopback, explicit worker registration and browser update check, CSP blocks provider connections',oldOpenDocumentRetainedOldScriptUntilReload:true,newWorkerRemovedPreviousCache:true,warmNavigationNewEntry:true,offlineNavigationNewEntry:true,signedInUserTested:false,activationTriggeredByAppVerified:false,production:false},null,2));
 console.log('Anonymous worker install, upgrade, online reload and offline reload passed.');
}finally{await ctx.close();await browser.close();await new Promise(r=>srv.close(r));}
