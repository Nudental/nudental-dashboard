// Local provisioning only. Create one public PKCE client record in an ephemeral
// workerd instance, then export only its public registration for private import.
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {writeFileSync} from 'node:fs';
if(!process.argv[2])throw Error('Supply an unused output file in a private directory');
const source=`import {OAuthAuthorizationServer} from '@cloudflare/workers-oauth-provider';
const provider=new OAuthAuthorizationServer({issuer:'https://agents.nudashboard.com',resources:['https://agents.nudashboard.com/mcp']});
export default {async fetch(req,env){
 const client=await provider.getOAuthApi(env).createClient({clientName:'Nu Dental Claude',
   tokenEndpointAuthMethod:'none',redirectUris:['https://claude.ai/api/mcp/auth_callback'],grantTypes:['authorization_code','refresh_token'],responseTypes:['code']});
 return Response.json({clientId:client.clientId});
}};`;
const bundled=await build({stdin:{contents:source,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'neutral',
  external:['cloudflare:*','node:*'],mainFields:['module','main'],write:false});
const mf=new Miniflare({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-06-01',compatibilityFlags:['nodejs_compat'],kvNamespaces:['OAUTH_KV']});
try{
 const {clientId}=await (await mf.dispatchFetch('http://localhost/')).json();
 const row=await (await mf.getKVNamespace('OAUTH_KV')).get('client:'+clientId,{type:'json'});
 if(!row||row.clientSecret||row.clientId!==clientId||row.tokenEndpointAuthMethod!=='none')throw Error('Unexpected registration');
 writeFileSync(process.argv[2],JSON.stringify(row),{flag:'wx',mode:0o600});
 console.log('Public client ID',clientId);
}finally{await mf.dispose();}
