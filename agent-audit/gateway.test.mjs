import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {generateKeyPair,SignJWT} from 'jose';
import {gateway,agents} from './gateway.mjs';
import {managedOAuth} from './oauth.mjs';

test('three independent MCP clients, fixed financial projection, durable peer messages and revocation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'audit-test-'));
  const tokens=Object.fromEntries(agents.map(a=>[a,randomBytes(32).toString('base64url')]));
  const now=Date.now(),hostname='agents.example.test';
  const config={hostname,clock:()=>now,stateFile:join(dir,'state'),grantsFile:join(dir,'grants'),reportFile:join(dir,'report')};
  const grants=agents.map(agent=>({agent,enabled:true,expires:now+1e6,hash:createHash('sha256').update(tokens[agent]).digest('hex')}));
  const persist=()=>writeFileSync(config.grantsFile,JSON.stringify(grants));persist();
  const offices=Object.fromEntries(['Barnegat','Brick','Eatontown','Staten Island'].map((a,i)=>[a,i===3?null:{netProduction:i,totalCollections:i,internal_note:'excluded'}]));
  const fixture={schema:1,generated:new Date(now).toISOString(),latest_source_transaction_date:{production:'2026-12-03',collections:'2026-12-04'},
    reports:{last_complete_month:{start:'2026-11-01',end:'2026-11-30',offices}}};
  writeFileSync(config.reportFile,JSON.stringify(fixture));
  let handle,db;
  const publisher=randomBytes(32).toString('base64url');
  function start(){
    db=new DatabaseSync(config.stateFile);
    handle=gateway({...config,db,readGrants:()=>JSON.parse(readFileSync(config.grantsFile)),
      readReport:()=>JSON.parse(readFileSync(config.reportFile)),writeReport:doc=>writeFileSync(config.reportFile,JSON.stringify(doc)),
      publisherHash:createHash('sha256').update(publisher).digest('hex')});
  }
  const close=()=>db.close();start();
  t.after(()=>{close();rmSync(dir,{recursive:true,force:true});});
  async function call(agent,name,args={},options={}){
    const body=JSON.stringify({jsonrpc:'2.0',id:1,method:options.method||'tools/call',params:{name,arguments:args}});
    const res=await handle(new Request('https://'+hostname+(options.path||'/mcp'),{method:'POST',headers:{
      authorization:'Bearer '+(tokens[agent]||'invalid'),'content-type':'application/json',...options.headers},body}));
    const raw=await res.text();
    const payload=raw?JSON.parse(raw):{};
    return {status:res.status,data:payload.result?.content?JSON.parse(payload.result.content[0].text):payload.result};
  }
  async function publish(secret,doc){
    return handle(new Request('https://'+hostname+'/snapshot',{method:'PUT',headers:{authorization:'Bearer '+secret},body:JSON.stringify(doc)}));
  }
  fixture.reports.month_to_date=fixture.reports.last_complete_month;
  assert.equal((await publish(tokens.codex,fixture)).status,401);
  assert.equal((await publish(publisher,fixture)).status,200);
  assert.equal(JSON.stringify(JSON.parse(readFileSync(config.reportFile))).includes('internal_note'),false);
  for(const agent of agents){
    assert.deepEqual((await call(agent,'whoami')).data,{agent});
    assert.equal((await call(agent,'ignored',{}, {method:'tools/list'})).data.tools.length,5);
  }
  const reports=await Promise.all(agents.map(a=>call(a,'report',{period:'last_complete_month'})));
  assert.equal(new Set(reports.map(x=>x.data.digest)).size,1);
  assert.deepEqual(reports[0].data.offices.Brick,{netProduction:1,totalCollections:1});
  assert.equal(reports[0].data.offices['Staten Island'],null);
  assert.equal((await call('codex','report',{period:'last_complete_month',office:'x'})).status,400);
  assert.equal((await call('codex','arbitrary_write')).status,403);
  assert.equal((await call('codex','whoami',{}, {path:'/dashboard/other'})).status,404);
  assert.equal((await call('unknown','whoami')).status,401);
  assert.equal((await call('codex','whoami',{}, {headers:{origin:'https://example.test'}})).status,403);
  const msg={recipient:'antigravity',kind:'review_requested',subject:'executive_overview',reference:reports[0].data.digest,request_id:randomUUID()};
  const id=(await call('codex','message',msg)).data.id;
  assert.equal((await call('codex','message',msg)).data.id,id);
  assert.equal((await call('codex','message',{...msg,sender:'claude-code'})).status,400);
  assert.equal((await call('codex','message',{...msg,kind:'acknowledged'})).status,409);
  await close();await start();
  assert.equal((await call('antigravity','inbox')).data.messages[0].id,id);
  assert.equal((await call('claude-code','inbox')).data.messages.length,0);
  const reply={recipient:'codex',kind:'review_passed',subject:msg.subject,parent:id,request_id:randomUUID()};
  assert.equal((await call('claude-code','message',reply)).status,403);
  assert.equal((await call('antigravity','message',reply)).data.sender,'antigravity');
  assert.equal((await call('codex','inbox')).data.messages[0].parent,id);
  const rotated=randomBytes(32).toString('base64url');
  grants.push({...grants[2],hash:createHash('sha256').update(rotated).digest('hex')});persist();
  grants[2].enabled=false;persist();
  assert.equal((await call('antigravity','whoami')).status,401);
  tokens.antigravity=rotated;assert.equal((await call('antigravity','whoami')).status,200);
  grants.at(-1).expires=now;persist();assert.equal((await call('antigravity','whoami')).status,401);
  assert.equal((await call('codex','whoami')).status,200);
  fixture.generated=new Date(now-46*60000).toISOString();writeFileSync(config.reportFile,JSON.stringify(fixture));
  assert.equal((await call('codex','report',{period:'last_complete_month'})).status,503);
});

test('OAuth accepts only the pinned subject, resource, client, and access-token type',async()=>{
  const {publicKey,privateKey}=await generateKeyPair('RS256');
  const config={issuer:'https://as.example.test',resource:'https://app.example.test/mcp',jwks:'https://as.example.test/keys',subject:'approved-agent',clientId:'claude-integration'};
  const provider=managedOAuth(config,publicKey);
  const sign=(fields={},typ='at+jwt')=>new SignJWT({client_id:config.clientId,scope:'dashboard:aggregate',...fields}).setProtectedHeader({alg:'RS256',typ}).setIssuer(config.issuer).setAudience(fields.aud??config.resource).setSubject(fields.sub??config.subject).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  assert.equal((await provider.verify(await sign())).actor,'claude-code');
  for(const fields of [{client_id:'other'},{sub:'other'},{aud:'https://other.example.test'}])await assert.rejects(async()=>provider.verify(await sign(fields)));
  await assert.rejects(async()=>provider.verify(await sign({},'JWT')));
});