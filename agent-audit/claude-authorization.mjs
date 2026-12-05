import {OAuthAuthorizationServer} from '@cloudflare/workers-oauth-provider';
import {createHash} from 'node:crypto';
import {scopes} from './oauth.mjs';

export const issuer='https://agents.nudashboard.com';
export const resource=issuer+'/mcp';
const callback='https://claude.ai/api/mcp/auth_callback';
const permitted=[...scopes,'offline_access'];
export const authority=new OAuthAuthorizationServer({
  issuer,tokenEndpoint:'/token',resources:[resource],scopesSupported:permitted,accessTokenTTL:600,
  refreshTokenTTL:90*86400,refreshTokenIdleTTL:90*86400,
  clientIdMetadataDocumentEnabled:false,allowTokenExchangeGrant:false
});

const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const reject=(status=400)=>new Response('Enrollment could not be completed. Return to the connector in Claude and start Connect again. Each approval page is valid for 10 minutes.',{status,headers:{'Cache-Control':'no-store'}});
async function readConsentForm(req){
  const limit=4096, declared=req.headers.get('content-length');
  if(req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded' ||
     (declared!==null && (!/^\d{1,4}$/.test(declared) || Number(declared)>limit)) || !req.body)return null;
  const reader=req.body.getReader(),decoder=new TextDecoder();
  let length=0,text='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return new URLSearchParams(text+decoder.decode());
      length+=value.byteLength;
      if(length>limit){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
  }finally{reader.releaseLock();}
}
function bound(request,client){
  return client && request.clientId===client && request.redirectUri===callback && request.resource===resource &&
    request.responseType==='code' && request.codeChallengeMethod==='S256' && /^[A-Za-z0-9_-]{43}$/.test(request.codeChallenge||'') &&
    request.scope.every(s=>permitted.includes(s));
}

export function localProvider(env){
  if(!env.OAUTH_KV || !env.CLAUDE_OAUTH_CLIENT)return null;
  return {
    metadata:{resource,authorization_servers:[issuer],scopes_supported:scopes,bearer_methods_supported:['header']},
    async verify(token){
      const identity=await authority.validateToken(resource,token,env);
      if(identity?.clientId!==env.CLAUDE_OAUTH_CLIENT || identity.userId!=='claude-code' ||
         identity.props?.agent!=='claude-code' || identity.audience!==resource)throw Error('Invalid registration');
      return {actor:'claude-code',scopes:new Set(identity.scope)};
    }
  };
}

export async function enrollment(req,env,ctx){
  const url=new URL(req.url);
  if(!env.OAUTH_KV || !env.CLAUDE_OAUTH_CLIENT)return reject(503);
  if(url.pathname!=='/authorize')return authority.fetch(req,env,ctx);
  const api=authority.getOAuthApi(env);
  try{
    if(req.method==='GET'){
      const parsed=await api.parseAuthRequest(req);
      if(!bound(parsed,env.CLAUDE_OAUTH_CLIENT))return reject();
      const transaction=await api.beginConsent(parsed);
      transaction.headers.set('Content-Type','text/html; charset=utf-8');
      transaction.headers.set('Cache-Control','no-store');
      transaction.headers.set('Referrer-Policy','strict-origin');
      transaction.headers.set('Content-Security-Policy',`default-src 'none'; form-action 'self' ${callback}; frame-ancestors 'none'; base-uri 'none'`);
      const labels={ 'dashboard:aggregate':'Read the four-office aggregate reports and source dates',
        'agent:inbox':'Read Claude’s private inbox','agent:message':'Send structured messages to the other two agents',
        'agent:identity':'Check Claude’s machine identity','offline_access':'Refresh access while the connector is active' };
      const items=parsed.scope.map(s=>'<li>'+escapeHtml(labels[s])+'</li>').join('');
      return new Response('<!doctype html><meta charset=utf-8><title>Connect Claude to Nu Dashboard</title>'+
        '<h1>Connect Claude to Nu Dashboard</h1><p>This grants the Claude connector access through <strong>claude.ai</strong>.</p><ul>'+items+
        '</ul><p>Enter the single-use enrollment credential provided on your workstation. This approval page is valid for 10 minutes.</p>'+
        '<form method="post" action="/authorize"><input name="handle" type="hidden" value="'+escapeHtml(transaction.handle)+'">'+
        '<label>Enrollment credential <input name="proof" type="password" autocomplete="off" maxlength="64"></label> '+
        '<button name="decision" value="approve">Connect Claude</button> <button name="decision" value="deny">Decline</button></form>',{headers:transaction.headers});
    }
    if(req.method!=='POST'||req.headers.get('origin')!==issuer)return reject(403);
    const form=await readConsentForm(req);
    if(!form)return reject();
    const handle=form.get('handle');
    if(!handle || handle.length>1024)return reject();
    if(form.get('decision')==='deny'){
      const denial=await api.denyConsent(req,handle);return new Response(null,{status:302,headers:denial.headers});
    }
    const proof=form.get('proof')||'';
    if(form.get('decision')!=='approve' || !/^[-_A-Za-z0-9]{43}$/.test(proof))return reject(403);
    const proofHash=createHash('sha256').update(proof).digest('hex');
    if(proofHash!==env.CLAUDE_ENROLL_HASH || !(Date.now()<Number(env.CLAUDE_ENROLL_UNTIL)))return reject(403);
    const consent=await api.approveConsent(req,handle);
    if(!bound(consent.request,env.CLAUDE_OAUTH_CLIENT))return reject();
    const consumed=await env.INBOX.getByName('nu-dental-peers').consumeEnrollment(proofHash);
    if(!consumed)return reject(403);
    const {redirectTo}=await api.completeAuthorization({request:consent.request,userId:'claude-code',
      scope:consent.request.scope,props:{agent:'claude-code'},metadata:{integration:'private Nu Dental reports'}});
    consent.headers.set('Location',redirectTo);
    return new Response(null,{status:302,headers:consent.headers});
  }catch{return reject();}
}
