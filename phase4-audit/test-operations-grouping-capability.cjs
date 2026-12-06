const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const parser=require(path.join(process.env.NDASH_PARSER_ROOT||path.join(__dirname,'../../rocket-source'),'node_modules/@babel/parser'));
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/components/GlobalFilterBar.jsx'),'utf8'),tree=parser.parse(source,{sourceType:'module',plugins:['jsx']});const vars=new Map();
function walk(n,fn){if(!n||typeof n!=='object')return;fn(n);for(const [key,v]of Object.entries(n)){if(['loc','start','end','extra'].includes(key))continue;if(Array.isArray(v))v.forEach(x=>walk(x,fn));else if(v&&typeof v==='object')walk(v,fn)}}walk(tree,n=>{if(n.type==='VariableDeclarator'&&n.id.type==='Identifier')vars.set(n.id.name,n.init)});
const code=n=>source.slice(n.start,n.end),safe=vm.runInNewContext('('+code(vars.get('buildSafeFilters'))+')');
function run(name,allowProviderType,value,scope={allowAllLocations:true,safeOffices:[]}){
const clampScopedOffices = vm.runInNewContext('('+code(vars.get('clampScopedOffices').arguments[0])+')', scope);
const state={},ctx={allowProviderType,clampScopedOffices,pendingOffices:['qa-one','qa-two'],pendingLOB:[],pendingViewBy:'location',pendingDate:'custom',pendingCustomStart:'2026-07-01',pendingCustomEnd:'2026-08-31',console:{warn:()=>{}},buildSafeFilters:safe,onFiltersChange:v=>state.output=v};for(const key of ['Date','Offices','LOB','ViewBy','CustomStart','CustomEnd'])ctx['setPending'+key]=v=>state[key]=v;ctx.setDirty=v=>state.dirty=v;vm.runInNewContext('('+code(vars.get(name).arguments[0])+')',ctx)(value);return JSON.parse(JSON.stringify(state))}
test('Operations incoming provider grouping resolves to its supported Location view',()=>assert.equal(vm.runInNewContext(code(vars.get('viewBy')),{allowProviderType:false,filters:{viewBy:'provider_type'}}),'location'));
test('shared grouping remains Provider Type where supported',()=>assert.equal(vm.runInNewContext(code(vars.get('viewBy')),{allowProviderType:true,filters:{viewBy:'provider_type'}}),'provider_type'));
test('unsupported grouping cannot be emitted by the selection callback',()=>{const r=run('handleViewByChange',false,'provider_type');assert.equal(r.ViewBy,'location');assert.equal(r.output.viewBy,'location');assert.deepEqual(r.output.selectedOfficeIds,['qa-one','qa-two']);assert.equal(r.output.customStartDate,'2026-07-01');assert.equal(r.output.customEndDate,'2026-08-31')});
test('supported grouping selection preserves the existing behavior',()=>{const r=run('handleViewByChange',true,'provider_type');assert.equal(r.ViewBy,'provider_type');assert.equal(r.output.viewBy,'provider_type')});
test('preset readback cannot reinstate unsupported grouping',()=>{const preset=Object.freeze({datePreset:'custom',selectedOfficeIds:['qa-one'],lineOfBusiness:[],viewBy:'provider_type',customStartDate:'2026-07-01',customEndDate:'2026-08-31'});const r=run('handleLoadPreset',false,preset);assert.equal(r.ViewBy,'location');assert.equal(r.output.viewBy,'location');assert.equal(r.output.customStartDate,preset.customStartDate);assert.deepEqual(r.output.selectedOfficeIds,preset.selectedOfficeIds);assert.equal(preset.viewBy,'provider_type')});
test('supported preset readback retains Provider Type and custom dates',()=>{const r=run('handleLoadPreset',true,{datePreset:'custom',viewBy:'provider_type',selectedOfficeIds:['qa-one'],customStartDate:'2026-07-01',customEndDate:'2026-08-31'});assert.equal(r.output.viewBy,'provider_type');assert.equal(r.CustomEnd,'2026-08-31')});
test('invalid preset does not emit or overwrite filters',()=>assert.deepEqual(run('handleLoadPreset',false,null),{}));
let dropdown=vars.get('ViewByDropdown'),disabled;
walk(dropdown,n=>{if(n.type==='JSXAttribute'&&n.name.name==='disabled')disabled=n.value.expression});
test('Provider Type option is visibly disabled only for unsupported views',()=>{function check(allowProviderType,value){return disabled?vm.runInNewContext(code(disabled),{allowProviderType,o:{value}}):false}assert.equal(check(false,'provider_type'),true);assert.equal(check(false,'location'),false);assert.equal(check(true,'provider_type'),false)});
const page=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/operations/index.jsx'),'utf8'),pageTree=parser.parse(page,{sourceType:'module',plugins:['jsx']});let optIn;
walk(pageTree,n=>{if(n.type==='JSXOpeningElement'&&n.name.name==='GlobalFilterBar')optIn=n.attributes.find(a=>a.name?.name==='allowProviderType')?.value.expression});
test('Operations declares the grouping limit at the shared filter boundary',()=>assert.equal(optIn?vm.runInNewContext(page.slice(optIn.start,optIn.end)):true,false));

test('manager presets are limited to the currently verified office choices', () => {
  const scope = { allowAllLocations: false, safeOffices: [{ id: 'qa-one' }, { id: 'qa-two' }] };
  const filtered = run('handleLoadPreset', false, { selectedOfficeIds: ['qa-one', 'unassigned'] }, scope);
  assert.deepEqual(filtered.output.selectedOfficeIds, ['qa-one']);
  const noLongerAssigned = run('handleLoadPreset', false, { selectedOfficeIds: ['unassigned'] }, scope);
  assert.deepEqual(noLongerAssigned.output.selectedOfficeIds, ['qa-one', 'qa-two']);
  const dependencies = vars.get('handleLoadPreset').arguments[1].elements.map((node) => node.name);
  assert.ok(dependencies.includes('clampScopedOffices'), 'preset must capture changes to office scope');
});
