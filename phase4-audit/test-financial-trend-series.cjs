const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');const root=path.resolve(__dirname,'../recovered-frontend'),parser=require(path.join(process.env.NDASH_PARSER_ROOT||root,'node_modules/@babel/parser'));
function find(n,p){if(!n||typeof n!=='object')return null;if(p(n))return n;for(const v of Object.values(n)){const r=find(v,p);if(r)return r}return null}function collect(n,p,result=[]){if(!n||typeof n!=='object')return result;if(p(n))result.push(n);for(const v of Object.values(n))collect(v,p,result);return result}
const chart=fs.readFileSync(path.join(root,'src/pages/financial-analytics/components/ChartVisualization.jsx'),'utf8'),ast=parser.parse(chart,{sourceType:'module',plugins:['jsx']}),fn=find(ast,n=>n.type==='VariableDeclarator'&&n.id?.name==='ChartVisualization').init;
for(const kind of ['Line','Bar'])test(kind+' displays only named, backed financial series',()=>{const nodes=collect(fn,n=>n.type==='JSXOpeningElement'&&n.name.name===kind),series=nodes.map(n=>Object.fromEntries(n.attributes.filter(a=>a.type==='JSXAttribute'&&['dataKey','name'].includes(a.name.name)).map(a=>[a.name.name,a.value.value])));assert.deepEqual(series,[{dataKey:'revenue',name:'Net Production'},{dataKey:'collections',name:'Total Collections'}])});
const {loadTrendPoint}=require('./financial-test-service.cjs');
const parent=fs.readFileSync(path.join(root,'src/pages/financial-analytics/index.jsx'),'utf8');
test('production less collections is never supplied as a profit result',()=>{
  const point=loadTrendPoint(parent,parser);
  const r=point([{grossProduction:90000,netProduction:80000,adjustments:-10000},{totalCollections:60000}]);
  assert.equal(r.revenue,80000);
  assert.equal(r.collections,60000);
  assert.equal(Object.hasOwn(r,'profit'),false);
  assert.equal(Object.hasOwn(r,'expenses'),false);
});
