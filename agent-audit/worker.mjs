import {DurableObject} from 'cloudflare:workers';
import {gateway} from './gateway.mjs';

const hostname='agents.nudashboard.com';
export class AgentInbox extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    const sql=ctx.storage.sql;
    const db={exec:q=>sql.exec(q),prepare:q=>({
      all:(...args)=>sql.exec(q,...args).toArray(),
      get:(...args)=>sql.exec(q,...args).toArray()[0],
      run:(...args)=>sql.exec(q,...args)
    })};
    sql.exec('CREATE TABLE IF NOT EXISTS latest (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)');
    this.handle=gateway({hostname,db,readGrants:()=>JSON.parse(env.AGENT_GRANTS||'[]'),
      publisherHash:env.PUBLISHER_HASH,oauth:env.OAUTH_REGISTRATION?JSON.parse(env.OAUTH_REGISTRATION):null,
      readReport:()=>JSON.parse(sql.exec('SELECT body FROM latest WHERE id=1').toArray()[0]?.body??'null'),
      writeReport:doc=>sql.exec('INSERT INTO latest VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body',JSON.stringify(doc))});
  }
  fetch(request){return this.handle(request);}
}
export default {
  fetch(request,env){
    const url=new URL(request.url);
    if(url.hostname!==hostname||url.protocol!=='https:'||url.search||!['/mcp','/snapshot','/.well-known/oauth-protected-resource/mcp'].includes(url.pathname))
      return new Response(null,{status:404});
    return env.INBOX.getByName('nu-dental-peers').fetch(request);
  }
};
