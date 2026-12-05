import {DurableObject} from 'cloudflare:workers';
import {gateway} from './gateway.mjs';
import {localProvider,enrollment} from './claude-authorization.mjs';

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
    sql.exec('CREATE TABLE IF NOT EXISTS consumed_enrollment (digest TEXT PRIMARY KEY)');
    this.handle=gateway({hostname,db,readGrants:()=>JSON.parse(env.AGENT_GRANTS||'[]'),
      publisherHash:env.PUBLISHER_HASH,authorizationServer:localProvider(env),
      readReport:()=>JSON.parse(sql.exec('SELECT body FROM latest WHERE id=1').toArray()[0]?.body??'null'),
      writeReport:doc=>sql.exec('INSERT INTO latest VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body',JSON.stringify(doc))});
  }
  fetch(request){return this.handle(request);}
  consumeEnrollment(digest){
    if(digest!==this.env.CLAUDE_ENROLL_HASH || !(Date.now()<Number(this.env.CLAUDE_ENROLL_UNTIL)))return false;
    return this.ctx.storage.sql.exec('INSERT OR IGNORE INTO consumed_enrollment VALUES(?) RETURNING digest',digest).toArray().length===1;
  }
}
export default {
  fetch(request,env,ctx){
    const url=new URL(request.url);
    if(url.hostname!==hostname||url.protocol!=='https:')return new Response(null,{status:404});
    if(['/authorize','/token','/.well-known/oauth-authorization-server'].includes(url.pathname))return enrollment(request,env,ctx);
    if(url.search||!['/mcp','/snapshot','/.well-known/oauth-protected-resource/mcp'].includes(url.pathname))
      return new Response(null,{status:404});
    return env.INBOX.getByName('nu-dental-peers').fetch(request);
  }
};
