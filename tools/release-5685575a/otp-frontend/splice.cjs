'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  createRequire
} = require('node:module');
const [frontend, frozen, receiptPath, staged, outputReceipt] = process.argv.slice(2);
const pinned = JSON.parse(fs.readFileSync(path.join(__dirname, 'splice-pins.json')));
const read = p => fs.readFileSync(p, 'utf8');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const req = createRequire(path.join(frontend, 'package.json'));
const esbuild = req('esbuild'),
  acorn = req('acorn');
assert.equal(esbuild.version, '0.19.12');
assert.equal(acorn.version, '8.16.0');
const receiptBytes = fs.readFileSync(receiptPath);
assert.equal(sha(receiptBytes), '0020329ac34d2e27d2e0a854e8a32bfacf9d97947cb007ad73242ac6792123d4');
const receipt = JSON.parse(receiptBytes);
const finalEntryHash = '77bdbf8701190b1bf3ed4765732e00727b295a1158747d40c896ed2886c904f9';
function inventory(root) {
  const result = {};
  for (const e of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true
  })) {
    assert(!e.isSymbolicLink(), 'Symlink in release');
    if (e.isDirectory()) continue;
    assert(e.isFile());
    const file = path.join(e.parentPath, e.name);
    const relative = path.relative(root, file).split(path.sep).join('/');
    result[relative] = sha(fs.readFileSync(file));
  }
  return result;
}
assert.equal(Object.keys(receipt.candidateFiles).length, 71);
assert.deepEqual(inventory(frozen), receipt.candidateFiles);
const original = read(path.join(frozen, receipt.entry));
assert.equal(sha(original), pinned.frozenParentSha);
const builtRoot = path.join(frontend, 'build');
const index = read(path.join(builtRoot, 'index.html'));
const entry = index.match(/src="(\/assets\/[^"]+\.js)"/)[1].slice(1);
const compiled = read(path.join(builtRoot, entry));
assert.equal(sha(compiled), pinned.reviewedBuildSha);
const ports = [];
for (const [name, pin] of Object.entries(pinned.ports)) {
  const [start, end] = pin.positions.old;
  const before = original.slice(start, end);
  const fragment = compiled.slice(...pin.positions.source);
  assert.equal(sha(before), pin.parentBefore, name);
  assert.equal(sha(fragment), pin.compiledSourceBefore, name);
  const params = pin.symbols.map(s => s.parameter).join(',');
  const args = pin.symbols.map(s => s.frozen).join(',');
  // Defer imported symbol resolution until render. Parameters prevent a new local
  // minified name from capturing an original dependency of the frozen runtime.
  const after = '((...__nuRenderArgs)=>((' + params + ')=>(' + fragment + ')(...__nuRenderArgs))(' + args + '))';
  assert.equal(sha(after), pin.output, name);
  ports.push({
    start,
    end,
    before,
    after
  });
}
const source = r => read(path.join(frontend, 'src', r)).replace(/\r\n/g, '\n');
const service = source('services/otpAuthService.js'),
  provider = source('contexts/AuthContext.jsx');
assert.equal(sha(service), 'b02c85f2bb81c25e6b8a9e89c160ec3f69bbfd8f029356ff2d195cf679fed184');
assert.equal(sha(provider), '4e619f7459f7e7939aebe671db642839b44b270820b18bf151dceec1cd835831');
const js = code => esbuild.transformSync(code, {
  target: 'es2017',
  minify: true,
  legalComments: 'none',
  charset: 'utf8'
}).code.trim();
const stripped = service.replace("import { DASHBOARD_API_ORIGIN } from '../config/dashboardEnvironment';", '').replaceAll('export async function ', 'async function ');
const transport = js('const __nuScopedOtp=(DASHBOARD_API_ORIGIN=>{' + stripped + ';return {checkTrustedDevice,sendLoginOtp,verifyLoginOtp}});');
const jsx = '<AuthContext.Provider value={value}>\n      {children}\n    </AuthContext.Provider>';
const body = provider.split('export const AuthProvider = ')[1].replace(jsx, 't.jsx(AuthContext.Provider,{value,children})');
const bound = js('var __nuGateFactory=(()=>{const {useState,useEffect,useCallback,useRef}=j; const AuthContext=DLe,supabase=Q,{checkTrustedDevice,sendLoginOtp,verifyLoginOtp}=__nuBoundOtp,evaluateGate=l5t,PROFILE_GATE_FIELDS=R5e,useOwnerRegisterProfile=__nuUseRegisterProfile;return ' + body + ';})();');
const [start, end] = pinned.providerSpan;
const before = original.slice(start, end);
assert.equal(sha(before), receipt.provider.newSha256);
ports.push({
  start,
  end,
  before,
  after: 'const __nuScopedOtpFactory=(()=>{' + transport + "return __nuScopedOtp;})();const __nuBoundOtp=__nuScopedOtpFactory('https://api.nudashboard.com');const c5t=(()=>{" + bound + 'return __nuGateFactory;})()'
});
let revised = original;
ports.sort((a, b) => b.start - a.start);
for (const part of ports) {
  assert.equal(revised.slice(part.start, part.end), part.before);
  revised = revised.slice(0, part.start) + part.after + revised.slice(part.end);
}
let reversed = revised;
for (const part of [...ports].reverse()) {
  assert.equal(reversed.split(part.after).length, 2);
  reversed = reversed.replace(part.after, part.before);
}
assert.equal(reversed, original);
assert.equal(sha(revised).slice(0, 16), pinned.tag);
const oldToken = '-account-gate-' + receipt.tag,
  newToken = '-account-gate-' + pinned.tag;
assert(!fs.existsSync(staged));
fs.cpSync(frozen, staged, {
  recursive: true
});
assert.equal(receipt.newFiles.length, 11);
for (const filename of receipt.newFiles) {
  assert(filename.includes(oldToken));
  const v = filename === receipt.entry ? revised : read(path.join(frozen, filename));
  const after = v.replaceAll(oldToken, newToken);
  assert(!after.includes(receipt.tag));
  assert.equal(after.replaceAll(newToken, oldToken), v);
  fs.writeFileSync(path.join(staged, filename.replace(oldToken, newToken)), after);
}
for (const shell of ['index.html', 'sw.js']) {
  const v = read(path.join(frozen, shell));
  const oldCache = 'nu-dental-gate-' + receipt.tag,
    newCache = 'nu-dental-gate-' + pinned.tag;
  const after = v.replaceAll(oldToken, newToken).replaceAll(oldCache, newCache);
  assert.notEqual(after, v);
  assert.equal(after.replaceAll(newToken, oldToken).replaceAll(newCache, oldCache), v);
  fs.writeFileSync(path.join(staged, shell), after);
}
const output = inventory(staged);
assert.equal(Object.keys(output).length, 82);
for (const [name, hash] of Object.entries(receipt.candidateFiles)) if (!['index.html', 'sw.js'].includes(name)) assert.equal(output[name], hash);
const finalEntry = receipt.entry.replace(oldToken, newToken);
assert.equal(output[finalEntry], finalEntryHash);
let jsModules = 0,
  edges = 0;
for (const name of Object.keys(output).filter(n => n.endsWith('.js'))) {
  const ast = acorn.parse(read(path.join(staged, name)), {
    sourceType: 'module',
    ecmaVersion: 'latest'
  });
  jsModules++;
  const stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== 'object') continue;
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(n.type)) {
      const spec = n.source?.value;
      if (typeof spec === 'string' && spec.startsWith('.')) {
        assert(Object.hasOwn(output, path.posix.normalize(path.posix.join(path.posix.dirname(name), spec))));
        edges++;
      }
    }
    if (name === finalEntry && n.type === 'CallExpression' && n.callee?.type === 'Identifier') {
      assert(!['a5t', 'i5t', 'o5t'].includes(n.callee.name), 'Legacy OTP call site remains');
    }
    for (const val of Object.values(n)) if (val && typeof val === 'object') stack.push(...(Array.isArray(val) ? val : [val]));
  }
}
fs.writeFileSync(outputReceipt, JSON.stringify({
  entry: finalEntry,
  entrySha: finalEntryHash,
  originalFiles: 71,
  retainedFiles: 69,
  candidateFiles: output,
  jsModules,
  relativeImportReferences: edges,
  oldEntryReversesExactly: true
}, null, 2) + '\n');
console.log('Verified', Object.keys(output).length, 'files,', jsModules, 'JavaScript modules and', edges, 'relative import references.');
