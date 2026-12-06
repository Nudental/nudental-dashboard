import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const req=createRequire(process.env.NU_DASHBOARD_TOOLCHAIN||path.resolve('../../hosted-owner-register-rehearsal/ui/source/recovered-frontend/package.json'));
const acorn=req('acorn');
const graph=JSON.parse(await fs.readFile('pages-graph.json','utf8'));
assert.equal(graph.entry_sha256,'5685575a26fdbb20e5fc7b133d29e3e439fe944ef36d79bd5dd2414fef460dfa');
const privateDir=process.env.NU_PRIVATE_OUTPUT||path.join(process.env.LOCALAPPDATA,'NuDashboard-switch-candidate');
const root=path.join(privateDir,graph.candidate_dirname);
const files=[];
async function walk(dir,rel=''){
 for(const entry of await fs.readdir(dir,{withFileTypes:true})){
   assert(!entry.isSymbolicLink());const file=rel+entry.name;
   if(entry.isDirectory())await walk(path.join(dir,entry.name),file+'/');
   else {assert(entry.isFile());files.push(file);}
 }
}
await walk(root);
assert.deepEqual(files.sort(),Object.keys(graph.candidate_files).sort());
const imports={}, lazy=[], srcnames={};
for(const name of files){
 const bytes=await fs.readFile(path.join(root,name));
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),graph.candidate_files[name],name);
 if(!name.endsWith('.js'))continue;
 const code=bytes.toString('utf8');const ast=acorn.parse(code,{ecmaVersion:'latest',sourceType:'module'});
 const edges=new Set();
 const stack=[ast];
 while(stack.length){
   const node=stack.pop();
   if(!node||typeof node!=='object')continue;
   if(node.type==='ImportDeclaration'||node.type==='ImportExpression'||node.type==='ExportAllDeclaration'||node.type==='ExportNamedDeclaration'){
     const ref=node.source?.value;
     if(typeof ref==='string'&&ref.startsWith('.')){
        const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(name),ref));
        assert(Object.hasOwn(graph.candidate_files,resolved),name+' unresolved relative import');
        edges.add(resolved);
        if(node.type==='ImportExpression'&&name===graph.entry)lazy.push(resolved);
     }
   }
   for(const prop of Object.values(node))if(prop&&typeof prop==='object')stack.push(...(Array.isArray(prop)?prop:[prop]));
 }
 imports[name]=[...edges].sort();
}
assert(new Set(lazy).size>=8);
for(const page of ['index.html','recover-account.html']){
 const text=await fs.readFile(path.join(root,page),'utf8');
 const refs=[...text.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(x=>x[1].slice(1));assert(refs.length>=2);
 assert(refs.every(x=>Object.hasOwn(graph.candidate_files,x)));
 if(page==='index.html')assert(refs.filter(x=>x.endsWith('.js')).every(x=>x.includes('-account-gate-')));
 srcnames[page]=refs;
}
const sw=await fs.readFile(path.join(root,'sw.js'),'utf8');
assert(sw.includes("'nu-dental-gate-41fe1c0ae19c5682'"));
assert(!sw.includes("'nu-dental-owner-"));
const checks={entry_sha256:graph.entry_sha256,all_file_hashes:files.length,valid_javascript_modules:Object.keys(imports).length,actual_relative_module_edges:Object.values(imports).reduce((n,x)=>n+x.length,0),main_dynamic_imports:[...new Set(lazy)].sort(),html_asset_references:srcnames,all_literal_relative_imports_resolved:true,new_main_index_and_worker:true,protected_output_contains_zero_extra_files:true,network_used:false};
await fs.writeFile('disk-readback.json',JSON.stringify(checks,null,2)+'\n');console.log(files.length,'files;',checks.valid_javascript_modules,'parsed JS assets;',checks.actual_relative_module_edges,'relative module edges.');
