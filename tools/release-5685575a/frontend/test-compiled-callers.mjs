// Exercise the six production event handlers from the final compiled entry, with synthetic UI dependencies.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const req=createRequire(process.env.NU_DASHBOARD_TOOLCHAIN || path.resolve('../../hosted-owner-register-rehearsal/ui/source/recovered-frontend/package.json'));
const acorn=req('acorn');assert.equal(acorn.version,'8.16.0');
const graph=JSON.parse(await fs.readFile('pages-graph.json','utf8'));
const entry=await fs.readFile(path.join(process.env.NU_PRIVATE_OUTPUT||path.join(process.env.LOCALAPPDATA,'NuDashboard-switch-candidate'),graph.candidate_dirname,graph.entry),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
assert.equal(sha(entry),graph.entry_sha256);
const specs=[
 ['header','async()=>{const v=await o();if(!(v&&v.superseded)&&!(v&&v.error))r("/login")'],
 ['blockedScreen','async()=>{const v=await o();if(!(v&&v.superseded)&&!(v&&v.error))d("/login"'],
 ['accountSettings','async()=>{try{await s({is_active:!1,status:"Inactive"});const v=await r()'],
 ['otpVerify','async()=>{if((i==null?void 0:i.length)!==Lc)'],
 ['otpSend','async()=>{if(!(p>0||m)){g(""),f(""),o(""),h(!0);try{const k=await i5t()']
];
const clients={};const hashes={};const cases=[];
for(const [name,needle] of specs){
 const offset=entry.indexOf(needle);assert(offset>=0);assert.equal(entry.indexOf(needle,offset+1),-1);
 const ast=acorn.parseExpressionAt(entry,offset,{ecmaVersion:'latest'});
 const node=ast.type==='SequenceExpression'?ast.expressions[0]:ast;
 assert.equal(node.type,'ArrowFunctionExpression');
 const source=entry.slice(node.start,node.end);hashes[name]=sha(source);
 clients[name]=bindings=>new Function(...Object.keys(bindings),'return ('+source+')')(...Object.values(bindings));
}
for(const name of ['header','blockedScreen','accountSettings']){
 for(const [state,result,expected] of [['success',{error:null},1],['superseded',{superseded:true},0],['error',{error:{message:'fixture'}},0]]){
   const calls=[];const nav=(...x)=>calls.push(x);const no=async()=>{};const logout=async()=>result;
   const deps=name==='header'?{o:logout,r:nav}:name==='blockedScreen'?{o:logout,d:nav}:{s:no,r:logout,i:nav};
   await clients[name](deps)();assert.equal(calls.length,expected);
   if(expected){assert.equal(calls[0][0],'/login');if(name==='blockedScreen')assert.deepEqual(calls[0][1],{replace:true});}
   cases.push(name+' logout '+state);
 }
}
const ignored=()=>{};
for(const [branch,name,reply] of [['verify','otpVerify',{verified:true}],['resend_disabled','otpSend',{reason:'otp_disabled'}],['resend_inherited_fallback','otpSend',{_failOpen:true}]]){
 for(const allowed of [true,false]){
   const paths=[];let advanced=0;let finish;
   const delayed=()=>new Promise(r=>{finish=r});
   const deps={i:'123456',Lc:6,d:false,f:ignored,u:ignored,o:ignored,l:false,o5t:delayed,fPe:ignored,
     p:0,m:false,g:ignored,h:ignored,i5t:delayed,y:ignored,e:(...x)=>paths.push(x),n:()=>{advanced++;return allowed},console:{warn:ignored,error:ignored}};
   const pending=clients[name](deps)();assert.equal(typeof finish,'function');finish(reply);await pending;
   assert.equal(advanced,1);assert.equal(paths.length,allowed?1:0);if(allowed)assert.deepEqual(paths,[['/',{replace:true}]]);
   cases.push(branch+' '+(allowed?'current':'superseded')+' challenge');
 }
}
for(const [name,response] of [['otpVerify',{verified:false,reason:'invalid_code'}],['otpSend',{sent:true}],['otpSend',{reason:'delivery_failed'}]]){
 const paths=[];let advanced=0;let sends=0;
 const bindings={i:'123456',Lc:6,d:false,f:ignored,u:ignored,o:ignored,l:false,o5t:async()=>response,fPe:()=>'',p:0,m:false,g:ignored,h:ignored,i5t:async()=>response,y:()=>{sends++},e:(...x)=>paths.push(x),n:()=>{advanced++;return true},console:{warn:ignored,error:ignored}};
 await clients[name](bindings)();assert.equal(paths.length,0);assert.equal(advanced,0);
 if(response.sent)assert.equal(sends,1);
 cases.push(name+' '+(response.reason||'normal send')+' leaves challenge in place');
}
await fs.writeFile('compiled-caller-tests.json',JSON.stringify({entry_sha256:graph.entry_sha256,synthetic:true,network:false,compiled_handler_sha256:hashes,cases},null,2)+'\n');
console.log(cases.length,'exact compiled caller checks passed');
