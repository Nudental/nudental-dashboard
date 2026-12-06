const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../recovered-frontend/src/pages/insurance-verify/index.jsx'),'utf8'),deps=process.env.NDASH_PARSER_ROOT||path.join(__dirname,'../recovered-frontend');const code=require(path.join(deps,'node_modules/esbuild')).transformSync(source,{loader:'jsx',format:'cjs'}).code;
function render(canSubmit) {
  let stateIndex = 0;
  const changes = [];
  const react = {
    createElement: (type, props, ...children) => ({type, props: props || {}, children: children.flat(Infinity)}),
    useState(initial) {
      const index = stateIndex++;
      return [index === 0 ? 'legacy' : initial, value => changes.push({index, value})];
    },
    useCallback: callback => callback,
    useRef: () => ({current: null}),
    useEffect: effect => effect()
  };
  const mocks = {
    react,
    'react-router-dom': {useSearchParams: () => [new URLSearchParams()]},
    '../../hooks/useRbacGuard': {useRbacGuard: () => ({canAccess: () => true, loading: false}), AccessDenied: () => null},
    '../../hooks/useRolePermissions': {__esModule: true, default: () => ({loading: false, hasPermission: key => key === 'workflow.insurance.submit' && canSubmit})}
  };
  const module = {exports: {}};
  const requireMock = name => mocks[name] || function QAComponent() {};
  vm.runInNewContext(code, {module, exports: module.exports, require: requireMock});
  return {tree: module.exports.default(), changes};
}
function nodes(n){return n&&typeof n==='object'?[n,...(n.children||[]).flatMap(nodes)]:[];}
function text(n){return typeof n==='string'?n:n&&typeof n==='object'?(n.children||[]).map(text).join(''):'';}
test('retired legacy site is replaced with an explicit unavailable state',()=>{const {tree}=render(true),all=nodes(tree);assert(!all.some(n=>n.type==='iframe'));assert.match(text(tree),/legacy form is currently unavailable/i);});
test('fallback opens the existing native queue and permitted new-request screen',()=>{const r=render(true),all=nodes(r.tree);for(const [label,value] of [['Open Request Queue','queue'],['Open New Request','new']]){const b=all.find(n=>n.type==='button'&&text(n)===label);assert(b);b.props.onClick();assert.equal(r.changes.at(-1).index,0);assert.equal(r.changes.at(-1).value,value);}});
test('fallback does not offer submission to a user without its existing permission',()=>{const all=nodes(render(false).tree);assert(all.some(n=>n.type==='button'&&text(n)==='Open Request Queue'));assert(!all.some(n=>n.type==='button'&&text(n)==='Open New Request'));});
