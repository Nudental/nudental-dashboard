#!/usr/bin/env node
// Applies the reviewed password-binding source change (PR 8) to the frozen
// 5685575a Pages candidate without rebuilding the application.
//
//   1. Swaps the spliced AuthContext provider (compile-provider.cjs output
//      e7bac744) for the reviewed provider compiled the same way.
//   2. Injects src/lib/sessionBoundPassword.js, compiled by esbuild 0.19.12, as
//      a single top-level IIFE (__nuPwBind) in the entry.
//   3. Edits the four page call sites in the entry, located by AST facts that
//      survive minification (property names, string literals, hook usage),
//      never by minified identifier names:
//        change-password  useAuth pattern + frozen form binding + bound PUT
//                         + clearMustChangePassword(binding)
//        account-settings useAuth pattern + frozen form binding + bound PUT
//        reset form       bound PUT with the recovery binding
//        reset page       begin/capture recovery binding + bound flag clear
//      The three submit components must match the workstation-read component
//      hashes (Babel/acorn function-node source slices) before any edit.
//   4. Re-versions the 11 account-gate modules and the service-worker cache.
//   5. Proves the edits reverse to the exact input bytes, parses every
//      JavaScript output, resolves every relative import and writes a receipt
//      with hashes only (no bundle text).
//
// Usage (private workstation; inputs never leave it):
//   NU_DASHBOARD_TOOLCHAIN=<package.json of a toolchain with esbuild 0.19.12 and acorn 8.16.0>
//   node adapt-password-pages.mjs --input <60-file candidate dir> --source <recovered-frontend dir> --output <new private dir>
//
// Fixture mode (--fixture) is for the offline self-test only: it skips the
// graph, provider and component-hash pins and the re-versioning step.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const fail = (message) => { throw new Error(`adapt-password-pages: ${message}`); };
const check = (cond, message) => { if (!cond) fail(message); };

export const PINS = Object.freeze({
  graphSha256: 'c689bf23636e39f09e4f6e409bdb07eded1906010260ba78732c9fb4b6c3efd2',
  entry: 'assets/index-BKMw_G2J-account-gate-41fe1c0ae19c5682.js',
  entrySha256: '5685575a26fdbb20e5fc7b133d29e3e439fe944ef36d79bd5dd2414fef460dfa',
  oldTag: '41fe1c0ae19c5682',
  compileProviderSha256: 'ecbdb821b24ad7bd9c32d3d1e157948f1938058f234317bf475558c2ddb4d297',
  oldProviderSha256: 'e7bac744d7dbd2db4b30b5c4425c5c1e75366707e84a14f8d86c1dc754d1058d',
  providerStart: 'const c5t=(()=>{',
  providerEnd: 'return __nuGateFactory;})()',
  // Filled from the reviewed source on the PR head (see README).
  authContextSourceSha256: '819e64e4a1115a5f16d663255dbde9a02cc16f9a35bd9d3f6743bd215e553c4f',
  newProviderSha256: '0a9437bba1ccf5eef3abbab332706db723e452c0e93d7cfc5e287623d33bcff0',
  helperSourceSha256: 'ef13a38470b1b71e2ccb3c44ff02dbce53bb36b025cf6ccfb08a2fb7778c27dd',
  helperCompiledSha256: '3d485039bd33435a34f6d08b96924d02d14a8f45802d7fc8afe7e92852fc3a74',
  // Workstation readback of the exact 5685575a entry (Dr.G, 2026-12-05).
  submitComponentSha256: [
    '7cb6ee3dbc17c6f1b5e65fceb4924bb2f4ce90f852654a859f9a2b8249961d78',
    'c1afebccd1ed337b818a38713d88d477ea1806ad6effe7db57be54760020a441',
    'ab658900ba8249359738dac82216ca5442e80c50f2f876f5aaceb2a6acdeb0a2',
  ],
});

function toolchain() {
  const manifest = process.env.NU_DASHBOARD_TOOLCHAIN;
  check(manifest && path.isAbsolute(manifest), 'NU_DASHBOARD_TOOLCHAIN must be an absolute package.json path');
  const req = createRequire(manifest);
  const esbuild = req('esbuild');
  const acorn = req('acorn');
  check(esbuild.version === '0.19.12', `esbuild 0.19.12 required, found ${esbuild.version}`);
  check(acorn.version === '8.16.0', `acorn 8.16.0 required, found ${acorn.version}`);
  return { esbuild, acorn };
}

// ── AST helpers ─────────────────────────────────────────────────────────────
const isFn = (n) => n && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression');
const keyName = (p) => p && p.type === 'Property' && !p.computed && (p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null);
const propName = (m) => m && m.type === 'MemberExpression' && !m.computed && m.property.type === 'Identifier' ? m.property.name : null;

function walk(root, visit) {
  const stack = [[root, []]];
  while (stack.length) {
    const [node, ancestors] = stack.pop();
    visit(node, ancestors);
    const next = ancestors.concat([node]);
    for (const key of Object.keys(node)) {
      if (key === 'start' || key === 'end' || key === 'type') continue;
      const v = node[key];
      if (Array.isArray(v)) { for (let i = v.length - 1; i >= 0; i -= 1) if (v[i] && typeof v[i].type === 'string') stack.push([v[i], next]); }
      else if (v && typeof v.type === 'string') stack.push([v, next]);
    }
  }
}
const collect = (root, pred) => { const out = []; walk(root, (n, a) => { if (pred(n, a)) out.push([n, a]); }); return out; };
const outermostFn = (ancestors) => ancestors.find(isFn) || null;
const nearestFn = (ancestors) => [...ancestors].reverse().find(isFn) || null;
const containsLiteral = (node, value) => collect(node, (n) => n.type === 'Literal' && n.value === value).length > 0;
// Optional chains may be native (a?.b()) or lowered by esbuild into
// `(t=X)==null?void 0:t.b()`. Both shapes are read as one chain.
const isVoid0 = (n) => n && n.type === 'UnaryExpression' && n.operator === 'void';
function loweringTemp(n) {
  if (!n || n.type !== 'ConditionalExpression' || !isVoid0(n.consequent)) return null;
  const t = n.test;
  if (!t || t.type !== 'BinaryExpression' || !['==', '==='].includes(t.operator) || !(t.right.type === 'Literal' && t.right.value === null)) return null;
  if (t.left.type === 'Identifier') return { name: t.left.name, source: t.left };
  if (t.left.type === 'AssignmentExpression' && t.left.operator === '=' && t.left.left.type === 'Identifier') return { name: t.left.left.name, source: t.left.right };
  return null;
}
// Segments from the outermost operation inward: {call:name,node} / {member:name}; plus the root.
function chain(node) {
  const segments = [];
  let n = node;
  for (;;) {
    if (n.type === 'ChainExpression') { n = n.expression; continue; }
    if (n.type === 'CallExpression') { segments.push({ call: propName(n.callee), node: n }); n = n.callee; continue; }
    if (n.type === 'MemberExpression') { segments.push({ member: propName(n) }); n = n.object; continue; }
    const temp = loweringTemp(n);
    if (temp) {
      const inner = chain(n.alternate);
      if (!(inner.root.type === 'Identifier' && inner.root.name === temp.name)) return { segments, root: n };
      segments.push(...inner.segments);
      if (temp.source.type === 'Identifier' && temp.source.name === temp.name) return { segments, root: temp.source };
      n = temp.source;
      continue;
    }
    return { segments, root: n };
  }
}
const callNames = (node) => chain(node).segments.filter((x) => 'call' in x);
// Lift a call to the whole expression that a native or lowered optional chain makes of it.
function lift(node, ancestors) {
  let target = node;
  let i = ancestors.length - 1;
  for (; i >= 0; i -= 1) {
    const p = ancestors[i];
    if (p.type === 'ChainExpression' && p.expression === target) { target = p; continue; }
    if (loweringTemp(p) && p.alternate === target) { target = p; continue; }
    if (p.type === 'MemberExpression' && p.object === target) { target = p; continue; }
    if (p.type === 'CallExpression' && p.callee === target) { target = p; continue; }
    break;
  }
  return { target, ancestors: ancestors.slice(0, i + 1) };
}

function isPasswordUpdateCall(n) {
  if (!(n.type === 'CallExpression' && propName(n.callee) === 'updateUser' && n.arguments.length === 1 && n.arguments[0].type === 'ObjectExpression'
    && n.arguments[0].properties.length === 1 && keyName(n.arguments[0].properties[0]) === 'password')) return false;
  return true;
}
// For a lifted password call: [call updateUser, member updateUser, member auth] on a plain client identifier.
function passwordClient(target) {
  const { segments, root } = chain(target);
  const ok = segments.length === 3 && segments[0].call === 'updateUser' && segments[1].member === 'updateUser' && segments[2].member === 'auth';
  check(ok && root.type === 'Identifier', 'password call is not <client>.auth.updateUser({password})');
  return root.name;
}

function useAuthPattern(component, key) {
  const found = collect(component, (n) => n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern'
    && n.init && n.init.type === 'CallExpression' && n.id.properties.some((p) => keyName(p) === key));
  check(found.length === 1, `expected one useAuth pattern with ${key} in its component, found ${found.length}`);
  const [decl] = found[0];
  check(!decl.id.properties.some((p) => p.type === 'RestElement'), 'useAuth pattern has a rest element');
  for (const k of ['authBinding', 'updatePasswordBound']) check(!decl.id.properties.some((p) => keyName(p) === k), `useAuth pattern already has ${k}`);
  return decl;
}

function useStateCallee(component, text) {
  const members = collect(component, (n) => n.type === 'CallExpression' && propName(n.callee) === 'useState')
    .map(([n]) => text.slice(n.callee.start, n.callee.end));
  if (members.length) {
    check(new Set(members).size === 1, 'component calls useState through more than one reference');
    return { callee: members[0], style: 'member' };
  }
  const named = collect(component, (n) => n.type === 'VariableDeclarator' && n.id.type === 'ArrayPattern' && n.init
    && n.init.type === 'CallExpression' && n.init.callee.type === 'Identifier')
    .map(([n]) => n.init.callee.name);
  check(named.length > 0 && new Set(named).size === 1, 'cannot identify the component useState reference');
  return { callee: named[0], style: 'identifier' };
}

// ── Edits with a reversal proof ─────────────────────────────────────────────
function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i += 1) check(sorted[i].start >= sorted[i - 1].end, 'overlapping edits');
  let out = '';
  let cursor = 0;
  const inverse = [];
  for (const e of sorted) {
    out += text.slice(cursor, e.start);
    inverse.push({ start: out.length, end: out.length + e.text.length, text: text.slice(e.start, e.end) });
    out += e.text;
    cursor = e.end;
  }
  out += text.slice(cursor);
  return { out, inverse };
}
const revert = (text, inverse) => applyEdits(text, inverse).out;

// ── Core: page call sites (shared by production and fixture modes) ──────────
export function adaptEntryPages(text, { acorn, helperCode, componentPins = null }) {
  const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' });
  const edits = [];
  const receipt = { sites: {} };
  const src = (n) => text.slice(n.start, n.end);

  // Password submit sites.
  const calls = collect(ast, (n) => isPasswordUpdateCall(n));
  check(calls.length === 3, `expected 3 in-app password updateUser calls in the entry, found ${calls.length}`);
  const components = new Map();
  for (const [call, ancestors] of calls) {
    const component = outermostFn(ancestors);
    const lifted = lift(call, ancestors);
    const clientName = passwordClient(lifted.target);
    check(component, 'password call outside a component function');
    const hash = sha(src(component));
    check(!components.has(component), 'two password calls in one component');
    let role;
    if (collect(component, (n) => n.type === 'ObjectPattern' && n.properties.some((p) => keyName(p) === 'clearMustChangePassword')).length) role = 'change-password';
    else if (collect(component, (n) => n.type === 'ObjectPattern' && n.properties.some((p) => keyName(p) === 'updateProfile')).length) role = 'account-settings';
    else if (containsLiteral(component, 'Failed to update password. Please try again.')) role = 'reset-form';
    else fail('unclassified password call');
    check(![...components.values()].some((c) => c.role === role), `duplicate ${role} component`);
    components.set(component, { role, hash, call, target: lifted.target, clientName });
  }
  if (componentPins) {
    const hashes = [...components.values()].map((c) => c.hash).sort();
    check(JSON.stringify(hashes) === JSON.stringify([...componentPins].sort()), `submit component hashes differ from the workstation readback: computed ${hashes.join(',')}`);
  }

  for (const [component, site] of components) {
    const value = site.call.arguments[0].properties[0].value;
    const { target } = site;
    if (site.role === 'reset-form') {
      edits.push({ start: target.start, end: target.end, text: `__nuPwBind.updatePasswordWithBinding(${site.clientName},__nuPwBind.resetBinding(),${src(value)})` });
      receipt.sites[site.role] = { componentSha256: site.hash, edits: 1 };
      continue;
    }
    const decl = useAuthPattern(component, site.role === 'change-password' ? 'clearMustChangePassword' : 'updateProfile');
    const hook = useStateCallee(component, text);
    const patternClose = decl.id.end - 1;
    check(text[patternClose] === '}', 'unexpected useAuth pattern end');
    const confirmKeys = site.role === 'change-password' ? ',passwordChangeState:__nuPCS,finishPasswordChange:__nuFPC' : '';
    edits.push({ start: patternClose, end: patternClose, text: `${decl.id.properties.length ? ',' : ''}authBinding:__nuAB,updatePasswordBound:__nuUPB${confirmKeys}` });
    edits.push({ start: decl.end, end: decl.end, text: `,[__nuFB]=${hook.callee}(()=>__nuAB)` });
    edits.push({ start: target.start, end: target.end, text: `__nuUPB(__nuFB,${src(value)})` });
    let count = 3;
    if (site.role === 'change-password') {
      const prop = decl.id.properties.find((p) => keyName(p) === 'clearMustChangePassword');
      check(prop.value.type === 'Identifier', 'clearMustChangePassword is not bound to an identifier');
      const local = prop.value.name;
      const clears = collect(component, (n) => n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === local);
      check(clears.length === 1 && clears[0][0].arguments.length === 0, 'expected one argument-free clearMustChangePassword call');
      const c = clears[0][0];
      edits.push({ start: c.start, end: c.end, text: `${local}(__nuFB)` });
      count += 1;
      // Confirmation: the success state comes from the provider (this account
      // only), and both "go to dashboard" paths finish through the provider.
      const isUseState = (n) => n && n.type === 'CallExpression' && text.slice(n.callee.start, n.callee.end) === hook.callee;
      const states = collect(component, (n) => n.type === 'VariableDeclarator' && n.id.type === 'ArrayPattern' && isUseState(n.init))
        .map(([n]) => n).sort((x, y) => x.start - y.start);
      const countdownAt = states.findIndex((n) => n.init.arguments.length === 1 && n.init.arguments[0].type === 'Literal' && n.init.arguments[0].value === 5);
      check(countdownAt > 0 && states.filter((n) => n.init.arguments[0]?.type === 'Literal' && n.init.arguments[0].value === 5).length === 1, 'expected one useState(5) countdown after the success state');
      const successDecl = states[countdownAt - 1];
      const arg = successDecl.init.arguments[0];
      const isFalse = arg && ((arg.type === 'Literal' && arg.value === false) || (arg.type === 'UnaryExpression' && arg.operator === '!' && arg.argument.type === 'Literal' && arg.argument.value === 1));
      check(successDecl.init.arguments.length === 1 && isFalse && successDecl.id.elements.length === 2, 'success state is not [x, setX] = useState(false)');
      edits.push({ start: successDecl.init.start, end: successDecl.init.end, text: '__nuPCS' });
      const homes = collect(component, (n) => n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.arguments.length === 1
        && n.arguments[0].type === 'Literal' && n.arguments[0].value === '/').map(([n]) => n);
      check(homes.length === 2 && new Set(homes.map((n) => n.callee.name)).size === 1, `expected two navigate("/") calls, found ${homes.length}`);
      for (const n of homes) edits.push({ start: n.start, end: n.end, text: `__nuFPC(${n.callee.name})` });
      count += 3;
    }
    receipt.sites[site.role] = { componentSha256: site.hash, edits: count, useState: hook.style };
  }

  // Reset page: recovery listener, its effect and the forced flag clear.
  const listeners = collect(ast, (n) => n.type === 'CallExpression' && propName(n.callee) === 'onAuthStateChange'
    && isFn(n.arguments[0]) && containsLiteral(n.arguments[0], 'PASSWORD_RECOVERY'));
  check(listeners.length === 1, `expected one recovery onAuthStateChange listener, found ${listeners.length}`);
  const [subscribe, subAncestors] = listeners[0];
  const listener = subscribe.arguments[0];
  check(listener.params.length >= 2 && listener.params.slice(0, 2).every((p) => p.type === 'Identifier'), 'recovery listener needs (event, session) identifiers');
  const effect = nearestFn(subAncestors);
  check(effect && effect.body.type === 'BlockStatement', 'recovery subscription is not inside a block-bodied effect');
  const page = outermostFn(subAncestors);
  const forced = collect(page, (n) => n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init
    && n.init.type === 'BinaryExpression' && n.init.operator === '==='
    && [n.init.left, n.init.right].some((s) => s.type === 'Literal' && s.value === '1')
    && [n.init.left, n.init.right].some((s) => collect(s, (c) => c.type === 'CallExpression' && propName(c.callee) === 'get' && c.arguments.length === 1 && c.arguments[0].type === 'Literal' && c.arguments[0].value === 'force').length === 1));
  check(forced.length === 1, `expected one force=1 flag in the reset page, found ${forced.length}`);
  const forcedName = forced[0][0].id.name;
  const [ev, se] = listener.params;
  edits.push({ start: effect.body.start + 1, end: effect.body.start + 1, text: '__nuPwBind.beginResetBinding();' });
  const capture = `__nuPwBind.captureResetBinding(${ev.name},${se.name},${forcedName})`;
  if (listener.body.type === 'BlockStatement') {
    edits.push({ start: listener.body.start + 1, end: listener.body.start + 1, text: `${capture};` });
  } else {
    edits.push({ start: listener.body.start, end: listener.body.start, text: `(${capture},` });
    edits.push({ start: listener.body.end, end: listener.body.end, text: ')' });
  }

  const clears = [];
  for (const [n, a] of collect(page, (c) => c.type === 'CallExpression' && propName(c.callee) === 'eq'
    && c.arguments[0]?.type === 'Literal' && c.arguments[0].value === 'id')) {
    const lifted = lift(n, a);
    const { segments, root } = chain(lifted.target);
    const calls = segments.filter((x) => 'call' in x);
    const names = calls.map((x) => x.call).join('>');
    if (names !== 'eq>update>from') continue;
    const upd = calls[1].node.arguments[0];
    const from = calls[2].node.arguments[0];
    if (!(upd?.type === 'ObjectExpression' && upd.properties.length === 1 && keyName(upd.properties[0]) === 'must_change_password')) continue;
    if (!(from?.type === 'Literal' && from.value === 'user_profiles')) continue;
    check(root.type === 'Identifier', 'reset page client is not a plain identifier');
    clears.push([lifted.target, root.name]);
  }
  check(clears.length === 1, `expected one forced must_change_password clear in the reset page, found ${clears.length}`);
  const [clearTarget, clientName] = clears[0];
  edits.push({ start: clearTarget.start, end: clearTarget.end, text: `__nuPwBind.clearMustChangePasswordWithBinding(${clientName},__nuPwBind.resetBinding())` });
  receipt.sites['reset-page'] = { componentSha256: sha(src(page)), edits: listener.body.type === 'BlockStatement' ? 3 : 4 };

  // Helper, once, at top level after any static imports.
  check(!text.includes('__nuPwBind') && !text.includes('__nuFB') && !text.includes('__nuAB') && !text.includes('__nuUPB'), 'entry already contains adapter names');
  const imports = ast.body.filter((s) => s.type === 'ImportDeclaration');
  const at = imports.length ? imports[imports.length - 1].end : 0;
  edits.push({ start: at, end: at, text: `${at ? '\n' : ''}${helperCode}\n` });

  const { out, inverse } = applyEdits(text, edits);
  acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'module' });
  check(revert(out, inverse) === text, 'page edits do not reverse to the input');
  check(collect(acorn.parse(out, { ecmaVersion: 'latest', sourceType: 'module' }), isPasswordUpdateCall).length === 0, 'an in-app password updateUser call remains');
  receipt.totalEdits = edits.length;
  return { out, inverse, receipt };
}

export function compileHelper(esbuild, source) {
  const code = esbuild.transformSync(source, { format: 'iife', globalName: '__nuPwBind', target: 'es2017', minify: true, legalComments: 'none', charset: 'utf8' }).code.trim();
  check(/^var __nuPwBind=/.test(code), 'unexpected helper wrapper');
  return code;
}

// ── Production mode ─────────────────────────────────────────────────────────
function listFiles(root) {
  const out = [];
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p); else out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  visit(root);
  return out.sort();
}

function relativeImports(acorn, code) {
  const specs = [];
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  walk(ast, (n) => {
    if ((n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ExportNamedDeclaration') && n.source) specs.push(n.source.value);
    if (n.type === 'ImportExpression' && n.source.type === 'Literal') specs.push(n.source.value);
  });
  return specs.filter((s) => typeof s === 'string' && (s.startsWith('./') || s.startsWith('../')));
}

function production(args) {
  const { esbuild, acorn } = toolchain();
  const input = path.resolve(args.input);
  const source = path.resolve(args.source);
  const output = path.resolve(args.output);
  check(!fs.existsSync(output), 'output directory must not exist');
  check(!output.startsWith(input + path.sep) && output !== input, 'output must be outside the input');

  for (const [k, v] of Object.entries(PINS)) check(typeof v !== 'string' || !v.startsWith('__PIN_'), `pin ${k} not filled`);
  const graphPath = path.join(here, '..', 'pages-graph.json');
  const graphBytes = fs.readFileSync(graphPath);
  check(sha(graphBytes) === PINS.graphSha256, 'pages-graph.json is not the pinned 5685575a graph');
  const graph = JSON.parse(graphBytes);
  check(graph.entry === PINS.entry && graph.entry_sha256 === PINS.entrySha256, 'graph entry differs from the pin');
  const files = listFiles(input);
  check(JSON.stringify(files) === JSON.stringify(Object.keys(graph.candidate_files).sort()), 'input file list differs from the 60-file graph');
  for (const f of files) check(sha(fs.readFileSync(path.join(input, f))) === graph.candidate_files[f], `input hash mismatch: ${f}`);
  check(sha(fs.readFileSync(path.join(here, '..', 'compile-provider.cjs'))) === PINS.compileProviderSha256, 'compile-provider.cjs differs from the pin');

  const authSource = fs.readFileSync(path.join(source, 'src/contexts/AuthContext.jsx'));
  check(sha(authSource) === PINS.authContextSourceSha256, 'AuthContext.jsx differs from the reviewed source');
  const compiled = spawnSync(process.execPath, [path.join(here, '..', 'compile-provider.cjs')], { input: authSource, env: process.env, maxBuffer: 1 << 26 });
  check(compiled.status === 0, `compile-provider failed: ${compiled.stderr}`);
  const provider = compiled.stdout.toString('utf8');
  check(sha(provider) === PINS.newProviderSha256, 'compiled provider differs from the reviewed build');
  const helperSource = fs.readFileSync(path.join(source, 'src/lib/sessionBoundPassword.js'), 'utf8');
  check(sha(helperSource) === PINS.helperSourceSha256, 'sessionBoundPassword.js differs from the reviewed source');
  const helperCode = compileHelper(esbuild, helperSource);
  check(sha(helperCode) === PINS.helperCompiledSha256, 'compiled helper differs from the reviewed build');

  const entryBytes = fs.readFileSync(path.join(input, PINS.entry));
  const entry = entryBytes.toString('utf8');
  check(Buffer.from(entry, 'utf8').equals(entryBytes), 'entry is not clean UTF-8');
  const a = entry.indexOf(PINS.providerStart);
  check(a >= 0 && entry.indexOf(PINS.providerStart, a + 1) < 0, 'provider start not unique');
  const z = entry.indexOf(PINS.providerEnd, a) + PINS.providerEnd.length;
  check(z > a + PINS.providerEnd.length, 'provider end not found');
  check(sha(entry.slice(a, z)) === PINS.oldProviderSha256, 'spliced provider differs from e7bac744');
  const swapped = entry.slice(0, a) + provider + entry.slice(z);

  const pages = adaptEntryPages(swapped, { acorn, helperCode, componentPins: PINS.submitComponentSha256 });
  const providerBack = revert(pages.out, pages.inverse);
  check(providerBack.slice(0, a) + entry.slice(a, z) + providerBack.slice(a + provider.length) === entry, 'provider swap does not reverse');

  // Re-version the account-gate modules and the shell cache.
  const oldToken = `-account-gate-${PINS.oldTag}`;
  const versioned = files.filter((f) => f.includes(oldToken));
  check(versioned.length === 11, `expected 11 account-gate modules, found ${versioned.length}`);
  const tag = sha(['password-binding-v1', PINS.entrySha256, sha(pages.out), sha(provider), sha(helperCode)].join('\n')).slice(0, 16);
  const newToken = `-account-gate-${tag}`;
  const written = {};
  fs.mkdirSync(output, { recursive: true });
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(output, f)), { recursive: true });
    fs.copyFileSync(path.join(input, f), path.join(output, f));
  }
  for (const f of versioned) {
    const before = f === PINS.entry ? pages.out : fs.readFileSync(path.join(input, f), 'utf8');
    const after = before.split(oldToken).join(newToken);
    const name = f.split(oldToken).join(newToken);
    check(!after.includes(PINS.oldTag), `${name} still references the old tag`);
    const original = fs.readFileSync(path.join(input, f), 'utf8');
    if (f !== PINS.entry) check(after.split(newToken).join(oldToken) === original, `${name} does not unrename to its input`);
    fs.writeFileSync(path.join(output, name), after);
    written[name] = sha(after);
  }
  for (const shell of ['index.html', 'sw.js']) {
    const before = fs.readFileSync(path.join(input, shell), 'utf8');
    let after = before.split(oldToken).join(newToken).split(`nu-dental-gate-${PINS.oldTag}`).join(`nu-dental-gate-${tag}`);
    check(after !== before && !after.includes(PINS.oldTag), `${shell} was not re-versioned cleanly`);
    check(after.split(`nu-dental-gate-${tag}`).join(`nu-dental-gate-${PINS.oldTag}`).split(newToken).join(oldToken) === before, `${shell} does not reverse`);
    fs.writeFileSync(path.join(output, shell), after);
    written[shell] = sha(after);
  }

  // Readback: every JS file parses, every relative import resolves, recovery untouched.
  const outFiles = listFiles(output);
  const hashes = {};
  for (const f of outFiles) {
    const data = fs.readFileSync(path.join(output, f));
    hashes[f] = sha(data);
    if (f.endsWith('.js') && !f.startsWith('vendor/')) {
      for (const spec of relativeImports(acorn, data.toString('utf8'))) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
        check(outFiles.includes(target), `${f} imports missing ${spec}`);
      }
    }
  }
  for (const f of files) if (!versioned.includes(f) && !['index.html', 'sw.js'].includes(f)) check(hashes[f] === graph.candidate_files[f], `${f} changed`);
  const newEntry = PINS.entry.split(oldToken).join(newToken);
  const receipt = {
    adapter: 'adapt-password-pages.mjs',
    adapterSha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))),
    inputGraphSha256: PINS.graphSha256,
    inputEntrySha256: PINS.entrySha256,
    toolchain: { esbuild: esbuild.version, acorn: acorn.version, node: process.version },
    provider: { oldSha256: PINS.oldProviderSha256, newSha256: sha(provider), sourceSha256: PINS.authContextSourceSha256 },
    helper: { sourceSha256: PINS.helperSourceSha256, compiledSha256: sha(helperCode) },
    sites: pages.receipt.sites,
    totalPageEdits: pages.receipt.totalEdits,
    reversalProof: true,
    tag,
    entry: newEntry,
    entrySha256: hashes[newEntry],
    newFiles: Object.keys(written).filter((f) => !['index.html', 'sw.js'].includes(f)).sort(),
    rewrittenShellFiles: ['index.html', 'sw.js'],
    preservedFiles: files.length - 2,
    assetCount: outFiles.length,
    candidateFiles: hashes,
  };
  const receiptText = `${JSON.stringify(receipt, null, 2)}\n`;
  const receiptPath = `${output}.password-binding-receipt.json`;
  fs.writeFileSync(receiptPath, receiptText);
  process.stdout.write(`adapted: ${outFiles.length} files, entry ${receipt.entrySha256}, tag ${tag}\nreceipt: ${receiptPath} ${sha(receiptText)}\n`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--fixture') args.fixture = true;
    else if (k.startsWith('--')) { args[k.slice(2)] = argv[i + 1]; i += 1; }
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  try {
    check(args.input && args.source && args.output, 'usage: --input <dir> --source <recovered-frontend> --output <dir>');
    if (args.fixture) fail('fixture mode is driven by test-adapter-fixture.mjs');
    production(args);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}
