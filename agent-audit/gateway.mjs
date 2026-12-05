import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { scopes, accessScope } from './oauth.mjs';

export const agents = ['codex', 'claude-code', 'antigravity'];
const offices = ['Barnegat', 'Brick', 'Eatontown', 'Staten Island'];
const periods = ['last_complete_month','month_to_date'];
const subjects = ['executive_overview','source_freshness','recovery','access','code_review'];
const kinds = ['review_requested','review_passed','discrepancy','access_blocked','acknowledged'];
const hash = s => createHash('sha256').update(s).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), {status});
const object = (properties={},required=[]) => ({type:'object',properties,required,additionalProperties:false});
const enumeration = values => ({type:'string',enum:values});
const tools = [
  ['whoami','Read your server-assigned identity.',object()],
  ['freshness','Read publication time and source transaction dates.',object()],
  ['report','Read four-office Executive Overview net production and collections in USD. Null means withheld.',object({period:enumeration(periods)},['period'])],
  ['inbox','Read the next page of your messages after a numeric message ID.',object({after:{type:'integer',minimum:0}})],
  ['message','Send an attributed, structured audit request or finding to another peer. Reference is an optional Git commit or report digest.',object({
    recipient:enumeration(agents),kind:enumeration(kinds),subject:enumeration(subjects),
    reference:{type:'string',pattern:'^([a-f0-9]{40}|[a-f0-9]{64})$'},parent:{type:'integer',minimum:1},
    request_id:{type:'string',format:'uuid'}
  },['recipient','kind','subject','request_id'])]
].map(([name,description,inputSchema])=>({name,description,inputSchema,annotations:{readOnlyHint:name!=='message',destructiveHint:false,openWorldHint:false}}));

function validate(tool, args) {
  const {properties,required}=tool.inputSchema;
  if(!args || typeof args!=='object' || Array.isArray(args) ||
      required.some(k=>!Object.hasOwn(args,k)) || Object.keys(args).some(k=>!Object.hasOwn(properties,k)))
    throw fail(400,'Invalid tool arguments');
  for(const [k,v] of Object.entries(args)){
    const p=properties[k];
    if((p.enum && !p.enum.includes(v)) || (p.type==='integer' && (!Number.isSafeInteger(v)||v<p.minimum)) ||
       (p.type==='string' && typeof v!=='string') || (p.pattern && !new RegExp(p.pattern).test(v)) ||
       (p.format==='uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v)))
      throw fail(400,'Invalid tool arguments');
  }
}

function selectReport(doc, period, now){
  const generated=Date.parse(doc.generated);
  if(doc.schema!==1 || !Number.isFinite(generated) || now-generated>45*60000 || generated>now+60000)
    throw fail(503,'Report publication stale or unavailable');
  const validDate=v=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().slice(0,10)===v;
  const dates=doc.latest_source_transaction_date;
  if(!validDate(dates?.production)||!validDate(dates?.collections))throw fail(503,'Invalid source dates');
  const meta={generated:new Date(generated).toISOString(),latest_source_transaction_date:{production:dates.production,collections:dates.collections}};
  if(!period)return meta;
  const row=doc.reports[period];
  if(!validDate(row?.start)||!validDate(row?.end)||row.start>row.end)throw fail(503,'Invalid reporting period');
  const projection={period,start:row.start,end:row.end,offices:{}};
  for(const office of offices){
    const value=row.offices?.[office];
    if(value===null){projection.offices[office]=null;continue;}
    if(!Number.isFinite(value?.netProduction)||!Number.isFinite(value?.totalCollections))throw fail(503,'Incomplete office data');
    projection.offices[office]={netProduction:value.netProduction,totalCollections:value.totalCollections};
  }
  return {...meta,...projection,digest:hash(JSON.stringify(projection))};
}

export function gateway({db, readGrants, readReport, writeReport, publisherHash, hostname, authorizationServer:provider, clock=Date.now}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS message(id INTEGER PRIMARY KEY,sender TEXT NOT NULL,recipient TEXT NOT NULL,
      kind TEXT NOT NULL,subject TEXT NOT NULL,reference TEXT,parent INTEGER,request_id TEXT NOT NULL,created TEXT NOT NULL,
      UNIQUE(sender,request_id));
    CREATE INDEX IF NOT EXISTS inbox_lookup ON message(recipient,id);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,agent TEXT NOT NULL,action TEXT NOT NULL,status INTEGER NOT NULL,created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rejected_auth(minute TEXT PRIMARY KEY,attempts INTEGER NOT NULL);`);
  const iso=()=>new Date(clock()).toISOString();
  async function identify(authorization){
    if(provider && /^Bearer [^\s]{20,8192}$/.test(authorization||'') && !/^Bearer [-_A-Za-z0-9]{43}$/.test(authorization)){
      try{return await provider.verify(authorization.slice(7));}
      catch{throw fail(401,'Invalid OAuth access token');}
    }
    const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization||'');
    if(!match)throw fail(401,'Machine credential required');
    const grants=readGrants();
    const digest=hash(match[1]);
    const matches=grants.filter(g=>g.hash===digest);
    if(matches.length!==1 || !agents.includes(matches[0].agent) || matches[0].enabled!==true ||
        !Number.isFinite(matches[0].expires) || matches[0].expires<=clock()) throw fail(401,'Invalid machine credential');
    if(provider && matches[0].agent==='claude-code')throw fail(401,'OAuth required for this client');
    return {actor:matches[0].agent,scopes:new Set(scopes)};
  }
  function send(actor,a){
    if(a.recipient===actor)throw fail(400,'Select a peer');
    if(a.parent!==undefined){
      const parent=db.prepare('SELECT * FROM message WHERE id=?').get(a.parent);
      if(!parent || parent.sender!==a.recipient || parent.recipient!==actor || parent.subject!==a.subject)
        throw fail(403,'Invalid reply target');
    }
    const values=[a.recipient,a.kind,a.subject,a.reference??null,a.parent??null];
    const existing=db.prepare('SELECT * FROM message WHERE sender=? AND request_id=?').get(actor,a.request_id);
    if(existing){
      if(['recipient','kind','subject','reference','parent'].some((k,i)=>existing[k]!==values[i]))throw fail(409,'Request ID already used');
      return {id:existing.id,sender:actor};
    }
    const row=db.prepare('INSERT INTO message(sender,recipient,kind,subject,reference,parent,request_id,created) VALUES(?,?,?,?,?,?,?,?) RETURNING id')
      .get(actor,...values,a.request_id,iso());
    return {id:row.id,sender:actor};
  }
  return async function handle(req){
    const url=new URL(req.url);
    let actor,action='protocol',status=200;
    const finish=(s,body,extra={})=>{status=s;return new Response(body===undefined?null:JSON.stringify(body),{status:s,headers:{'cache-control':'no-store',...(body===undefined?{}:{'content-type':'application/json'}),...extra}});};
    try {
      const origin=req.headers.get('origin');
      if(url.hostname!==hostname || url.protocol!=='https:' || (origin && origin!=='https://claude.ai'))throw fail(403,'Invalid authority or origin');
      if(url.search)return finish(404);
      if(url.pathname==='/snapshot' && req.method==='PUT'){
        const token=/^Bearer ([-_A-Za-z0-9]{43})$/.exec(req.headers.get('authorization')||'');
        if(!token || hash(token[1])!==publisherHash)throw fail(401,'Publisher credential required');
        actor='publisher';action='publish';
        const doc=await readJson(req);
        const metadata=selectReport(doc,null,clock());
        const sanitized={schema:1,...metadata,reports:{}};
        for(const period of periods){
          const {start,end,offices}=selectReport(doc,period,clock());
          sanitized.reports[period]={start,end,offices};
        }
        const previous=readReport();
        if(previous && Date.parse(previous.generated)>Date.parse(sanitized.generated))throw fail(409,'Newer report already published');
        writeReport(sanitized);
        return finish(200,{generated:sanitized.generated});
      }
      if(provider && url.pathname==='/.well-known/oauth-protected-resource/mcp' && req.method==='GET')return finish(200,provider.metadata);
      if(url.pathname!=='/mcp')return finish(404);
      const identity=await identify(req.headers.get('authorization'));
      actor=identity.actor;
      if(req.method!=='POST')return finish(405,undefined,{allow:'POST'});
      if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw fail(415,'JSON required');
      const msg=await readJson(req);
      if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string')throw fail(400,'Invalid MCP request');
      if(msg.id===undefined)return finish(202);
      if(!(Number.isSafeInteger(msg.id)||(typeof msg.id==='string'&&msg.id.length<=80)))throw fail(400,'Invalid request ID');
      const reply=result=>finish(200,{jsonrpc:'2.0',id:msg.id,result});
      if(msg.method==='initialize'){
        const versions=['2025-11-25','2025-06-18','2025-03-26'];
        return reply({protocolVersion:versions.includes(msg.params?.protocolVersion)?msg.params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'nu-dashboard-agent-audit',version:'1.0.0'}});
      }
      if(msg.method==='ping')return reply({});
      if(msg.method==='tools/list')return reply({tools:tools.filter(t=>identity.scopes.has(accessScope[t.name]))});
      if(msg.method!=='tools/call')return finish(200,{jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Unsupported method'}});
      const tool=tools.find(t=>t.name===msg.params?.name);
      if(!tool || !identity.scopes.has(accessScope[tool.name]))throw fail(403,'Outside agent scope');
      action=tool.name;
      const args=msg.params.arguments??{};
      validate(tool,args);
      let value;
      if(action==='whoami')value={agent:actor};
      if(action==='inbox')value={messages:db.prepare('SELECT id,sender,recipient,kind,subject,reference,parent,created FROM message WHERE recipient=? AND id>? ORDER BY id LIMIT 100').all(actor,args.after??0)};
      if(action==='message')value=send(actor,args);
      if(action==='report'||action==='freshness')value=selectReport(readReport(),args.period,clock());
      return reply({content:[{type:'text',text:JSON.stringify(value)}]});
    }catch(err){return finish(err.status||503,{error:err.status?err.message:'Service unavailable'},err.status===401?{'www-authenticate':provider?'Bearer resource_metadata="https://'+hostname+'/.well-known/oauth-protected-resource/mcp"':'Bearer realm="Nu Dashboard agents"'}:{});}
    finally{
      if(actor)db.prepare('INSERT INTO audit(agent,action,status,created) VALUES(?,?,?,?)').run(actor,action,status,iso());
      else if(status===401)db.prepare('INSERT INTO rejected_auth VALUES(?,1) ON CONFLICT(minute) DO UPDATE SET attempts=attempts+1').run(iso().slice(0,16));
    }
  };
}

async function readJson(req){
  const reader=req.body?.getReader();
  if(!reader)throw fail(400,'Missing body');
  let length=0;
  const chunks=[];
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>12288){await reader.cancel();throw fail(413,'Request too large');}
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch(e){if(e.status)throw e;throw fail(400,'Invalid JSON');}
  finally{reader.releaseLock();}
}
