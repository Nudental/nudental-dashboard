import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {Miniflare} from 'miniflare';

test('bundled Worker persists a projected report and attributed reply in an isolated SQLite Durable Object',async t=>{
  const names=['codex','antigravity','claude-code'];
  const token=()=>randomBytes(32).toString('base64url');
  const hash=v=>createHash('sha256').update(v).digest('hex');
  const grants=names.map(agent=>({agent,credential:token()}));
  const publisher=token();
  const mf=new Miniflare({workers:[{name:'audit',modules:true,scriptPath:'.wrangler/build/worker.js',compatibilityDate:'2026-06-01',compatibilityFlags:['nodejs_compat'],
    durableObjects:{INBOX:{className:'AgentInbox',useSQLite:true}},bindings:{
      AGENT_GRANTS:JSON.stringify(grants.map(g=>({agent:g.agent,hash:hash(g.credential),enabled:true,expires:Date.now()+60000}))),PUBLISHER_HASH:hash(publisher)}}]});
  t.after(()=>mf.dispose());
  async function send(path,key,method,value){
    return mf.dispatchFetch('https://agents.nudashboard.com'+path,{method,headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(value)});
  }
  async function call(key,name,args={}){
    const r=await send('/mcp',key,'POST',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
    assert.equal(r.status,200);return JSON.parse((await r.json()).result.content[0].text);
  }
  const offices=Object.fromEntries(['Barnegat','Brick','Eatontown','Staten Island'].map(n=>[n,{netProduction:123,totalCollections:98}]));
  const sample={start:'2026-11-01',end:'2026-11-30',offices};
  const fixture={schema:1,generated:new Date().toISOString(),latest_source_transaction_date:{production:'2026-12-03',collections:'2026-12-04'},
    reports:{last_complete_month:sample,month_to_date:sample}};
  assert.equal((await send('/snapshot',publisher,'PUT',fixture)).status,200);
  const digests=[];
  for(const {agent,credential} of grants){assert.equal((await call(credential,'whoami')).agent,agent);
    digests.push((await call(credential,'report',{period:'last_complete_month'})).digest);}
  assert.equal(new Set(digests).size,1);
  const first=await call(grants[0].credential,'message',{recipient:'antigravity',kind:'review_requested',subject:'executive_overview',reference:digests[0],request_id:randomUUID()});
  const request=(await call(grants[1].credential,'inbox')).messages[0];assert.equal(request.id,first.id);
  await call(grants[1].credential,'message',{recipient:'codex',kind:'review_passed',subject:request.subject,parent:request.id,request_id:randomUUID()});
  assert.equal((await call(grants[0].credential,'inbox')).messages[0].sender,'antigravity');
  assert.equal((await send('/snapshot',grants[0].credential,'PUT',fixture)).status,401);
});
