// Run from recovered-frontend: node tests/route-access-lifecycle.mjs [directory containing playwright-core]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dependencies = createRequire(path.join(root, 'package.json'));
const browserDependencies = createRequire(path.resolve(process.argv[2] || root, 'package.json'));
const {chromium} = browserDependencies('playwright-core');
const routes = ['dentrix-diagnostics', 'manual-production-entry', 'metric-alert-thresholds', 'payroll-audit', 'provider-performance', 'transaction-audit'];
const childNames = ['DentrixDiagnosticsContent', 'ManualProductionContent', 'MetricAlertThresholdsContent', 'PayrollAuditContent', 'ProviderPerformanceContent', 'TransactionAudit'];
const auth = "export const useAuth = () => window.auth; export const AuthProvider = ({children}) => children;";
const permissions = "export default () => ({loading:window.auth.loading,hasPermission:()=>window.auth.userProfile?.role==='super_admin'});";
const imports = routes.map((r,i) => 'import R'+i+' from "./pages/'+r+'";').join('\n');
const fixture = imports + [
 "import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';",
 "import OfficeContext from './contexts/OfficeContext';import {ThemeProvider} from './contexts/ThemeContext';import {ToastProvider} from './contexts/ToastContext';import {HelpProvider} from './contexts/HelpContext';import {YearComparisonProvider} from './contexts/YearComparisonContext';",
 "const office={id:'00000000-0000-4000-8000-000000000001',name:'Synthetic Office'}; const context={offices:[office],selectedOffice:office,selectedOfficeId:office.id,officeDisplayName:office.name,canSwitchOffice:false,isSingleOfficeUser:true,officesLoading:false,canAccessOffice:()=>true};",
 "const components=[R0,R1,R2,R3,R4,R5];const Page=components[Number(location.hash.slice(1))];const target=createRoot(document.getElementById('app'));",
 "window.mounts=0;window.active=0;window.revision=0;",
 "const draw=phase=>{const owner=phase==='owner'||phase==='loading';const id=owner?'00000000-0000-4000-8000-000000000002':'00000000-0000-4000-8000-000000000003';const role=owner||phase==='admin'?'super_admin':'staff';const profile={id,role,__nuRegisterOwner:owner,is_active:true,is_approved:true,assigned_office_ids:[office.id]};window.auth={user:{id},userProfile:profile,loading:phase==='loading',isAuthenticated:true};target.render(<MemoryRouter><ThemeProvider><OfficeContext.Provider value={context}><ToastProvider><HelpProvider><YearComparisonProvider><Page/><RenderMarker phase={phase}/></YearComparisonProvider></HelpProvider></ToastProvider></OfficeContext.Provider></ThemeProvider></MemoryRouter>);};",
 "function RenderMarker({phase}){React.useEffect(()=>{window.revision++;},[phase]);return null;};window.draw=draw;draw('loading');"
].join('\n');
const {build} = dependencies('esbuild');
const result = await build({
 absWorkingDir:root,stdin:{contents:fixture,loader:'jsx',resolveDir:path.join(root,'src')},outfile:'test-fixture.js',bundle:true,write:false,jsx:'automatic',
 loader:{'.js':'jsx','.png':'dataurl','.svg':'dataurl','.woff2':'dataurl','.woff':'dataurl','.ico':'dataurl'},nodePaths:[path.join(root,'src')],logLevel:'silent',
 define:{'process.env.NODE_ENV':'"production"','import.meta.env':JSON.stringify({MODE:'test',VITE_SUPABASE_URL:'https://storage.example.invalid',VITE_SUPABASE_ANON_KEY:'synthetic',VITE_ASCEND_API_KEY:'synthetic'})},
 plugins:[{name:'lifecycle-observer',setup(b){
  b.onResolve({filter:/\/(AuthContext|useRolePermissions)(\.jsx?)?$/},args=>({path:args.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path.includes('AuthContext')?auth:permissions,loader:'js'}));
  b.onLoad({filter:/index\.jsx$/},args=>{
   const index=routes.indexOf(path.basename(path.dirname(args.path)));if(index<0)return;
   const source=fs.readFileSync(args.path,'utf8'), child=childNames[index];
   const declaration=source.split('\n').find(line=>line.startsWith('const '+child+' = ') || line.startsWith('function '+child+'('))?.trimEnd();
   assert(declaration?.endsWith('{'),'Missing content component for '+routes[index]);
   const observe=" React.useEffect(()=>{window.mounts++;window.active++;return ()=>{window.active--;};},[]); ";
   return {contents:source.replace(declaration,match=>match+observe),loader:'jsx'};
  });
 }}]
});
const bundle=result.outputFiles.find(file=>file.path.endsWith('.js')).contents;
const browser=await chromium.launch({executablePath:process.env.NU_AUDIT_CHROME || (process.platform==='win32'?path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'):undefined),args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
 for(const [i,route] of routes.entries()){
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.routeWebSocket('**/*',ws=>ws.close());
  await context.route('**/*',req=>{
   const url=new URL(req.request().url());
   if(url.origin==='https://ui.example.invalid')return req.fulfill(url.pathname==='/fixture.js'?{contentType:'application/javascript',body:Buffer.from(bundle)}:{contentType:'text/html',body:'<div id="app"></div><script src="/fixture.js"></script>'});
   return req.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,HEAD,POST,OPTIONS'},contentType:'application/json',body:req.request().method()==='HEAD'?'':'[]'});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('https://ui.example.invalid/#'+i);
  await page.waitForFunction(()=>window.revision===1);
  assert.deepEqual(await page.evaluate(()=>[window.mounts,window.active]),[0,0],route+' loading');
  const phases=[['owner',1],['loading',0],['staff',0],['admin',route==='transaction-audit'?0:1],['owner',1]];
  for(const [phase,expected] of phases){
   const revision=await page.evaluate(phase=>{const revision=window.revision;window.draw(phase);return revision;},phase);
   await page.waitForFunction(previous=>window.revision>previous,revision);
   assert.equal(await page.evaluate(()=>window.active),expected,route+' '+phase);
  }
  assert.deepEqual(errors,[],route);await context.close();console.log(route+' passed');
 }
}finally{await browser.close();}
