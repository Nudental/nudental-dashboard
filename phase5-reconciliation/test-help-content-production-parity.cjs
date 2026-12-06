const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../recovered-frontend'),runtime=process.env.NDASH_PARSER_ROOT||root,parser=require(path.join(runtime,'node_modules/@babel/parser')),gen=require(path.join(runtime,'node_modules/@babel/generator')).default;
function find(n,p){if(!n||typeof n!=='object')return null;if(p(n))return n;for(const v of Object.values(n)){const r=find(v,p);if(r)return r;}return null;}
const source=parser.parse(fs.readFileSync(path.join(root,'src/components/HelpCenter/helpArticles.js'),'utf8'),{sourceType:'module'});
const sourceData=find(source,n=>n.type==='VariableDeclarator'&&n.id.name==='HELP_ARTICLES').init;
let productionData;
if(process.env.NDASH_PRODUCTION_ENTRY){const bytes=fs.readFileSync(process.env.NDASH_PRODUCTION_ENTRY);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'0230990f6d6c765c9b9b80b24c50e2ca1d4b9c6b828701622500841a20da01e8');const ast=parser.parse(bytes.toString(),{sourceType:'module'});productionData=find(ast,n=>n.type==='VariableDeclarator'&&n.id.name==='HS').init;assert.ok(productionData);}
function data(node){assert.equal(node.type,'ArrayExpression');assert.equal(find(node,n=>['CallExpression','NewExpression','FunctionExpression','ArrowFunctionExpression','MemberExpression','AssignmentExpression'].includes(n.type)),null);return JSON.parse(JSON.stringify(vm.runInNewContext('('+gen(node).code+')',{}, {timeout:1000})));}
// The November 13 manual update (668e755) added the first article and edited three others.
// Pin both sides of those four editorial changes and compare every other article in full.
const manualUpdates = new Map([
  [101, {before: null, after: '7fe4047b330f57d07461e04f8b289891e02b3eac55cf5c1c47e7e888b2a1df9d'}],
  [17, {before: '14d882f0640a82ecb97fd24deec3cdf1593725d3fd5f77f2b59ae5096340cde3', after: '95f715dcd0dcab7ee7146fc614f4f3639969fbca73b49317205df30daae88ab3'}],
  [29, {before: '43ee7f8896f9215519e0606f512adb7cb242af8fb044c6dbaf4a142fab0942f7', after: '6ce04a20edbc77f1b92be7a20ac1a6ce9158ff5182638cb4da94f8810a786bc9'}],
  [31, {before: '81658ced26e9009d794f3120c8197e7efdf487335531f33a83f906affa8f0b87', after: 'c7d9834bff112cf3ac8cd6c57d6839f46a404dd4473e5c2bdc1cbc0d0afda58a'}]
]);

test('Help matches the archived release and the four reviewed manual updates', {skip: !productionData}, () => {
  const current = data(sourceData);
  const archived = data(productionData);
  const hash = article => crypto.createHash('sha256').update(JSON.stringify(article)).digest('hex');
  const archiveById = new Map(archived.map(article => [article.id, article]));
  assert.deepEqual(current.map(article => article.id), [101, ...archived.map(article => article.id)], 'Unexpected article ordering');
  const observedUpdates = new Set();
  for (const article of current) {
    const previous = archiveById.get(article.id);
    const approved = manualUpdates.get(article.id);
    if (approved) {
      assert.equal(previous ? hash(previous) : null, approved.before, 'Archived article ' + article.id);
      assert.equal(hash(article), approved.after, 'Reviewed article ' + article.id);
      observedUpdates.add(article.id);
    } else {
      assert.deepEqual(article, previous, 'Unreviewed article changed ' + article.id);
    }
  }
  assert.equal(observedUpdates.size, manualUpdates.size);
});
