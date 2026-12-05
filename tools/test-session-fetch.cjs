const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/lib/dashboardFetch.js'),'utf8');

function fixture() {
  let session = 'synthetic-existing-session';
  let failure = null;
  const calls = [];
  const context = { URL, Request, Headers, DASHBOARD_API_ORIGIN:'https://api.nudashboard.com',
    supabase:{auth:{getSession:async()=>({data:{session:session?{access_token:session}:null},error:failure})}},
    fetch:async(input,init)=>{calls.push({input,init});return {status:200};} };
  vm.createContext(context);
  vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export async function','async function')+'\nthis.invoke = dashboardFetch;',context);
  return {calls,invoke:context.invoke,setSession(value){session=value;},setFailure(value){failure=value;}};
}

test('actual browser wrapper preserves current identity for old, new and absent application headers', async()=>{
  const f=fixture();
  for(const key of ['synthetic-old-key','synthetic-new-key',null]) {
    const headers=key?{'X-API-Key':key}:{};
    await f.invoke('https://api.nudashboard.com/v2/production/summary',{headers});
    const sent=f.calls.at(-1).init;
    assert.equal(sent.headers.get('Authorization'),'Bearer synthetic-existing-session');
    assert.equal(sent.headers.get('X-API-Key'),key);
    assert.equal(sent.redirect,'error');
  }
});

test('fresh session replaces old bearer and sign-out or refresh failure stops before fetch',async()=>{
  const f=fixture();
  await f.invoke('https://api.nudashboard.com/v2/payroll/runs');
  f.setSession('synthetic-new-session');
  await f.invoke('https://api.nudashboard.com/v2/payroll/runs',{headers:{Authorization:'Bearer synthetic-stale'}});
  assert.equal(f.calls.at(-1).init.headers.get('Authorization'),'Bearer synthetic-new-session');
  f.setSession(null);
  await assert.rejects(f.invoke('https://api.nudashboard.com/v2/payroll/runs'),/Sign in/);
  f.setSession('synthetic-new-session');f.setFailure({message:'synthetic expired'});
  await assert.rejects(f.invoke('https://api.nudashboard.com/v2/payroll/runs'),/Sign in/);
  assert.equal(f.calls.length,2);
});

test('Request objects retain body/method and use the newly verified session',async()=>{
  const f=fixture();
  const input=new Request('https://api.nudashboard.com/v2/reports/export',{
    method:'POST',body:'{"synthetic":true}',headers:{'Content-Type':'application/json','X-API-Key':'synthetic-old'}});
  await f.invoke(input);
  assert.equal(f.calls[0].input,input);
  assert.equal(f.calls[0].init.headers.get('Content-Type'),'application/json');
  assert.equal(f.calls[0].init.headers.get('Authorization'),'Bearer synthetic-existing-session');
  assert.equal(input.method,'POST');
});

test('health and unrelated providers never receive a Dashboard session automatically',async()=>{
  const f=fixture();f.setSession(null);
  await f.invoke('https://api.nudashboard.com/health');
  await f.invoke('https://provider.example.invalid/metadata');
  assert.equal(f.calls[0].init.headers,undefined);
  assert.equal(f.calls[0].init.redirect,'error');
  assert.equal(f.calls[1].init,undefined);
});
