import {createRemoteJWKSet,jwtVerify} from 'jose';

export const scopes=['dashboard:aggregate','agent:inbox','agent:message','agent:identity'];
export const accessScope={whoami:'agent:identity',report:'dashboard:aggregate',freshness:'dashboard:aggregate',inbox:'agent:inbox',message:'agent:message'};

export function managedOAuth(config, keySet){
  if(!config)return null;
  if(!config.subject||!config.clientId||!config.issuer||!config.jwks||!config.resource)throw Error('Incomplete OAuth registration');
  for(const url of [config.issuer,config.jwks,config.resource])if(new URL(url).protocol!=='https:')throw Error('HTTPS required');
  const keys=keySet??createRemoteJWKSet(new URL(config.jwks),{timeoutDuration:4000});
  return {
    metadata:{resource:config.resource,authorization_servers:[config.issuer],scopes_supported:scopes,bearer_methods_supported:['header']},
    verify:async token=>{
      const {payload}=await jwtVerify(token,keys,{issuer:config.issuer,audience:config.resource,algorithms:['RS256'],typ:'at+jwt',
        requiredClaims:['sub','client_id','scope','exp','iat'],maxTokenAge:'15m'});
      if(payload.sub!==config.subject||payload.client_id!==config.clientId)throw Error('Unregistered client');
      return {actor:'claude-code',scopes:new Set(String(payload.scope).split(' '))};
    }
  };
}
