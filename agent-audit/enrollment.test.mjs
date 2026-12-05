import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {Miniflare} from 'miniflare';

test('Claude enrollment needs owner proof and S256, refreshes its own grant, and refuses enrollment replay',async t=>{
  const origin='https://agents.nudashboard.com',resource=origin+'/mcp',client='nu-dashboard-test-client';
  const proof=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  const hash=(s,encoding='hex')=>createHash('sha256').update(s).digest(encoding);
  const callback='https://claude.ai/api/mcp/auth_callback';
  const mf=new Miniflare({workers:[{name:'audit',modules:true,scriptPath:'.wrangler/build/worker.js',compatibilityDate:'2026-06-01',compatibilityFlags:['nodejs_compat'],
    kvNamespaces:['OAUTH_KV'],durableObjects:{INBOX:{className:'AgentInbox',useSQLite:true}},bindings:{
      CLAUDE_OAUTH_CLIENT:client,CLAUDE_ENROLL_HASH:hash(proof),CLAUDE_ENROLL_UNTIL:String(Date.now()+600000),AGENT_GRANTS:'[]'}}]});
  t.after(()=>mf.dispose());
  const kv=await mf.getKVNamespace('OAUTH_KV','audit');
  await kv.put('client:'+client,JSON.stringify({clientId:client,clientName:'Nu Dashboard Claude',redirectUris:[callback],tokenEndpointAuthMethod:'none',
    authMethodExplicit:true,grantTypes:['authorization_code','refresh_token'],responseTypes:['code'],registrationDate:Math.floor(Date.now()/1000)}));
  const q=new URLSearchParams({client_id:client,redirect_uri:callback,response_type:'code',code_challenge:hash(verifier,'base64url'),
    code_challenge_method:'S256',state:'local-check',resource,scope:'dashboard:aggregate agent:identity agent:inbox agent:message offline_access'});
  const fetch=(path,init)=>mf.dispatchFetch(origin+path,{...init,redirect:'manual'});
  const metadata=(await (await fetch('/.well-known/oauth-authorization-server')).json());
  assert.equal(metadata.token_endpoint,origin+'/token');
  assert.equal((await fetch('/.well-known/oauth-protected-resource/mcp')).status,200);
  assert.equal((await fetch('/authorize?'+q.toString().replace('S256','plain'))).status,400);
  async function begin(){
    const r=await fetch('/authorize?'+q);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('referrer-policy'),'strict-origin');
    assert.ok(r.headers.get('content-security-policy').includes("form-action 'self' "+callback+";"));
    const cookie=r.headers.get('set-cookie').split(';')[0],handle=(await r.text()).match(/name="handle" type="hidden" value="([^"]+)"/)[1];
    return {cookie,handle};
  }
  async function approve({cookie,handle},secret){
    const body=new URLSearchParams({proof:secret,handle,decision:'approve'}).toString();
    return fetch('/authorize',{method:'POST',headers:{cookie,origin,'content-type':'application/x-www-form-urlencoded'},body});
  }
  const tx=await begin();
  const formHeaders={'content-type':'application/x-www-form-urlencoded',origin,cookie:tx.cookie};
  assert.equal((await fetch('/authorize',{method:'POST',headers:{...formHeaders,origin:'null'},body:'decision=approve'})).status,403);
  assert.equal((await fetch('/authorize',{method:'POST',headers:formHeaders,body:'x'.repeat(4097)})).status,400);
  assert.equal((await approve(tx,randomBytes(32).toString('base64url'))).status,403);
  const allowed=await approve(tx,proof);
  assert.equal(allowed.status,302);
  const redirect=new URL(allowed.headers.get('location'));
  assert.equal(redirect.origin+redirect.pathname,callback);assert.equal(redirect.searchParams.get('state'),'local-check');
  assert.equal((await approve(await begin(),proof)).status,403);
  const exchange=params=>fetch('/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params).toString()});
  const issued=await exchange({grant_type:'authorization_code',client_id:client,code:redirect.searchParams.get('code'),code_verifier:verifier,redirect_uri:callback,resource});
  assert.equal(issued.status,200);const credentials=await issued.json();assert.ok(credentials.refresh_token);
  const who=token=>fetch('/mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'whoami',arguments:{}}})});
  for(const token of [credentials.access_token,(await (await exchange({grant_type:'refresh_token',client_id:client,refresh_token:credentials.refresh_token,resource})).json()).access_token]){
    const r=await who(token);assert.equal(r.status,200);assert.equal(JSON.parse((await r.json()).result.content[0].text).agent,'claude-code');
  }
});
