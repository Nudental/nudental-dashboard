// Native desktop adapter. The encrypted credential stays outside plugin configuration.
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
const name=process.argv[2];
if(process.platform!=='win32'||!['codex','antigravity'].includes(name))throw Error('Expected desktop agent');
const file=join(process.env.LOCALAPPDATA,'NuDashboardAgents',name+'.dpapi');
const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const script=`$ErrorActionPreference='Stop'
$s=Get-Content -Raw -LiteralPath $env:NU_AGENT_FILE | ConvertTo-SecureString
$p=[System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
try { [Console]::Write([System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)) }
finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }`;
const r=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,NU_AGENT_FILE:file},encoding:'utf8',windowsHide:true,timeout:10000});
if(r.status!==0||!/^[-_A-Za-z0-9]{43}$/.test(r.stdout))throw Error('Agent credential unavailable');
const secret=r.stdout;
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of lines){
  let msg;
  try {
    if(line.length>12288)throw Error();
    msg=JSON.parse(line);
    const res=await fetch('https://agents.nudashboard.com/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{authorization:'Bearer '+secret,'content-type':'application/json',accept:'application/json, text/event-stream'},body:line});
    if(!res.ok)throw Error('Gateway HTTP '+res.status);
    if(msg.id!==undefined){
      const body=await res.json();
      if(body.id!==msg.id || body.jsonrpc!=='2.0')throw Error('Invalid gateway reply');
      process.stdout.write(JSON.stringify(body)+'\n');
    }
  }catch(e){
    if(msg?.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,error:{code:-32001,message:/^Gateway HTTP \d{3}$/.test(e.message)?e.message:'Gateway unavailable'}})+'\n');
  }
}
