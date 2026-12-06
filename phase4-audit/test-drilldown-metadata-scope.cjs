const { financialTestService, OFFICE, LOCATION } = require('./financial-test-service.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm'),parser=require(path.join(process.env.NDASH_PARSER_ROOT,'node_modules/@babel/parser'));
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/financial-analytics/components/HierarchicalFilter.jsx'),'utf8'),ast=parser.parse(source,{sourceType:'module',plugins:['jsx']});
function find(n,name){if(!n||typeof n!=='object')return;if(n.type==='VariableDeclarator'&&n.id.name===name)return n;for(const v of Object.values(n)){for(const c of Array.isArray(v)?v:[v]){const found=find(c,name);if(found)return found}}}
const memo=find(ast,'locationId').init.arguments[0],fetch=find(ast,'fetchFilterOptions').init.arguments[0],locations={[OFFICE.one]:LOCATION.one,[OFFICE.two]:LOCATION.two,[OFFICE.three]:LOCATION.three,[OFFICE.four]:LOCATION.four};
function resolve(appliedOffices){return vm.runInNewContext('('+source.slice(memo.start,memo.end)+')',{...financialTestService({},locations),appliedOffices,getLocationIdByOfficeId:id=>Object.hasOwn(locations,id)?locations[id]:null})()}
test('drill-down options retain both selected office locations',()=>assert.equal(resolve([OFFICE.one,OFFICE.two]),[LOCATION.one,LOCATION.two].join(',')));
test('drill-down options retain all four explicit offices',()=>assert.equal(resolve([OFFICE.one,OFFICE.two,OFFICE.three,OFFICE.four]),[LOCATION.one,LOCATION.two,LOCATION.three,LOCATION.four].join(',')));
test('drill-down options preserve single-office behavior',()=>assert.equal(resolve([OFFICE.one]),LOCATION.one));
test('Only explicit all requests unscoped filter metadata',()=>{
  assert.equal(resolve(['all']),null);
  for(const offices of [undefined,[],[OFFICE.one,'all']]) assert.equal(resolve(offices),undefined);
});
test('duplicate offices do not duplicate the requested locations',()=>assert.equal(resolve([OFFICE.one,OFFICE.two,OFFICE.one]),[LOCATION.one,LOCATION.two].join(',')));
test('Unknown office scope withholds the lookup locally',()=>assert.equal(resolve(['missing']),undefined));
test('An invalid office in a pair withholds the entire lookup',()=>assert.equal(resolve([OFFICE.one,'missing']),undefined));
test('the actual filter lookup receives the complete scope and unchanged dates',async()=>{const calls=[],state={},locationId=resolve([OFFICE.one,OFFICE.two]);await vm.runInNewContext('('+source.slice(fetch.start,fetch.end)+')',{locationId,startDate:'2026-01-01',endDate:'2026-06-30',ascendApi:{getFinancialFilterOptions:async(...args)=>{calls.push(args);return{paymentMethods:[]}}},setLoadingOptions:v=>state.loading=v,setOptionsError:v=>state.error=v,setFilterOptions:v=>state.data=v,console:{warn(){}}})();assert.deepEqual(calls,[['2026-01-01','2026-06-30',[LOCATION.one,LOCATION.two].join(',')]]);assert.equal(state.loading,false);assert.equal(state.error,null);assert.ok(state.data)});
