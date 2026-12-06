'use strict';

const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict'),
  {
    createRequire
  } = require('node:module');
const [parentEntry, reviewedEntry, frozenEntry, toolchain] = process.argv.slice(2);
if (!toolchain) throw Error('Pass the parent and reviewed synthetic JS entry paths with adjacent maps, the frozen entry path and an absolute toolchain package.json');
const req = createRequire(path.resolve(toolchain)),
  acorn = req('acorn'),
  babel = req('@babel/parser'),
  traverse = req('@babel/traverse').default,
  tm = req('@jridgewell/trace-mapping');
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
const pinned = JSON.parse(fs.readFileSync(path.join(__dirname, 'splice-pins.json')));
const segments = {
  challenge: ['Verify Your Identity', '6-digit'],
  layout: ['profileGateStatus', '/otp-challenge', 'pending-approvals-toast-'],
  routes: ['/financial-analytics', '/otp-challenge', '/forgot-password', '/staff-directory'],
  toast: ['toast_', 'exiting', 'dismiss'],
  years: ['refetchYears', 'getYearColor', 'monthly_executive_analytics']
};
function walk(n, fn) {
  if (!n?.type) return;
  fn(n);
  for (const v of Object.values(n)) {
    if (Array.isArray(v)) for (const c of v) walk(c, fn);else if (v?.type) walk(v, fn);
  }
}
function get(file, withMap) {
  const entry = fs.readFileSync(file, 'utf8'),
    tree = acorn.parse(entry, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      ranges: true,
      locations: true
    }),
    found = {};
  const sm = withMap ? new tm.TraceMap(JSON.parse(fs.readFileSync(file + '.map'))) : null;
  walk(tree, n => {
    if (!['FunctionDeclaration', 'ArrowFunctionExpression', 'FunctionExpression'].includes(n.type)) return;
    const txt = entry.slice(n.start, n.end);
    for (const [k, need] of Object.entries(segments)) if (need.every(t => txt.includes(t)) && (!found[k] || n.end - n.start < found[k].end - found[k].start)) found[k] = n;
  });
  const defs = new Map();
  function binding(id) {
    if (id?.type === 'Identifier' && sm) defs.set(id.name, tm.originalPositionFor(sm, id.loc.start));
  }
  for (const node of tree.body) {
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') binding(node.id);
    if (node.type === 'VariableDeclaration') for (const d of node.declarations) binding(d.id);
    if (node.type === 'ImportDeclaration') for (const im of node.specifiers) binding(im.local);
  }
  return {
    entry,
    sm,
    found,
    defs
  };
}
const old = get(path.resolve(parentEntry), true),
  head = get(path.resolve(reviewedEntry), true),
  frozen = get(path.resolve(frozenEntry), false);
assert.equal(sha(old.entry), '385b7fb924aab4e46dfdcb8ff0f1e7d109e1b6f807332f976f27f04612a5e678');
assert.equal(sha(head.entry), pinned.reviewedBuildSha);
assert.equal(sha(frozen.entry), pinned.frozenParentSha);
function extDetailed(m, node) {
  const b = babel.parse('(' + m.entry.slice(node.start, node.end) + ')'),
    idx = new Map();
  traverse(b, {
    ReferencedIdentifier(p) {
      if (!p.scope.getBinding(p.node.name)) idx.set(node.start + p.node.start - 1, p.node.name);
    }
  });
  return idx;
}
function scrub(n, skip, key, parent) {
  if (!n || typeof n !== 'object') return n;
  if (n === skip) return 'KNOWN_LOGOUT';
  if (Array.isArray(n)) return n.map(x => scrub(x, skip, '', n));
  if (n.type === 'Identifier') return {
    type: n.type,
    name: key === 'property' && parent?.type === 'MemberExpression' && !parent.computed || key === 'key' && parent?.type === 'Property' && !parent.computed ? n.name : '$'
  };
  return Object.fromEntries(Object.entries(n).filter(([k]) => !['start', 'end', 'loc', 'range', 'raw'].includes(k)).map(([k, v]) => [k, scrub(v, skip, k, n)]));
}
function logout(m, fn) {
  const candidates = [];
  walk(fn, n => {
    if (n.type === 'ArrowFunctionExpression' && n.async && n.params.length === 0) {
      const s = m.entry.slice(n.start, n.end);
      if (s.includes('superseded') && s.includes('.error') && s.includes('"/login"') && n.body.body?.length === 2) candidates.push(n);
    }
  });
  assert.equal(candidates.length, 1);
  return candidates[0];
}
async function proveLogout(m, n) {
  const body = m.entry.slice(n.start, n.end);
  const ext = [...new Set(extDetailed(m, n).values())];
  assert.equal(ext.length, 2);
  for (const v of [null, undefined, {}, {
    error: true
  }, {
    superseded: true
  }, {
    error: true,
    superseded: true
  }]) {
    const logs = [];
    const first = n.body.body[0].declarations[0].init.argument.callee.name;
    assert(ext.includes(first));
    const bind = ext.map(s => s === first ? async () => v : (...args) => logs.push(args));
    await Function(...ext, 'return (' + body + ')()')(...bind);
    assert.deepEqual(logs, v?.error || v?.superseded ? [] : [['/login', {
      replace: true
    }]]);
  }
}
const associations = new Map(),
  conflicts = [],
  reports = {};
function semantic(m, name) {
  const pos = m.defs.get(name);
  return pos?.source && pos?.name ? pos.source + '|' + pos.name : null;
}
const allowedGlobals = new Set(['setTimeout', 'clearTimeout', 'console', 'window', 'navigator', 'document', 'Date', 'Math', 'Set', 'Array', 'Number', 'String', 'Boolean', 'parseInt', 'Object', 'Promise', 'Error', 'undefined', 'globalThis', 'localStorage']);
async function build() {
  for (const k in segments) {
    const a = old.found[k],
      b = frozen.found[k];
    const skipA = k === 'layout' ? logout(old, a) : null,
      skipB = k === 'layout' ? logout(frozen, b) : null;
    if (skipA) {
      await proveLogout(old, skipA);
      await proveLogout(frozen, skipB);
    }
    assert.deepEqual(scrub(a, skipA), scrub(b, skipB), 'parent frozen structural preimage mismatch: ' + k);
    const ea = extDetailed(old, a),
      eb = extDetailed(frozen, b);
    function map(n, m) {
      if (n === skipA) return;
      if (!n || !m || typeof n !== 'object') return;
      if (n.type === 'Identifier' && ea.has(n.start)) {
        const original = ea.get(n.start);
        assert(eb.has(m.start), 'free/local mismatch: ' + k);
        const actual = eb.get(m.start),
          key = semantic(old, original);
        if (!key) {
          assert(allowedGlobals.has(original) && actual === original, 'unknown external on parent: ' + k + '/' + original);
          return;
        }
        if (associations.has(key) && associations.get(key) !== actual) conflicts.push(key);
        associations.set(key, actual);
        return;
      }
      if (Array.isArray(n)) {
        for (let i = 0; i < n.length; i++) map(n[i], m[i]);
        return;
      }
      for (const prop of Object.keys(n)) {
        if (!['start', 'end', 'loc', 'range', 'raw'].includes(prop)) map(n[prop], m[prop]);
      }
    }
    map(a, b);
    reports[k] = {
      parentBefore: sha(frozen.entry.slice(b.start, b.end)),
      parentStructureVerified: true,
      logoutTruthTable: !!skipA
    };
  }
  assert.equal(conflicts.length, 0, 'ambiguous symbol maps');
  for (const k in segments) {
    const n = head.found[k],
      before = frozen.found[k],
      refs = [...new Set(extDetailed(head, n).values())].sort(),
      params = [],
      args = [];
    for (const x of refs) {
      const key = semantic(head, x);
      if (!key) {
        assert(allowedGlobals.has(x), 'unknown reviewed external: ' + k + '/' + x);
        continue;
      }
      assert(associations.has(key), 'missing mapping: ' + k + ' ' + key);
      const f = associations.get(key);
      params.push(x);
      args.push(f);
    }
    assert.equal(new Set(params).size, params.length);
    const fragment = head.entry.slice(n.start, n.end);
    const adapted = '((...__nuRenderArgs)=>((' + params.join(',') + ')=>(' + fragment + ')(...__nuRenderArgs))(' + args.join(',') + '))';
    const graph = frozen.entry.slice(before.start, before.end);
    assert.equal(frozen.entry.split(graph).length, 2, 'unique frozen anchor ' + k);
    const stored = pinned.ports[k];
    assert.deepEqual(params.map((parameter, i) => ({
      parameter,
      frozen: args[i],
      source: semantic(head, parameter)
    })), stored.symbols);
    assert.deepEqual([before.start, before.end], stored.positions.old);
    assert.deepEqual([n.start, n.end], stored.positions.source);
    assert.equal(sha(adapted), stored.output);
    assert.equal(sha(graph), stored.parentBefore);
    assert.equal(sha(fragment), stored.compiledSourceBefore);
  }
  console.log('Five component correspondences, every non-global dependency and both logout truth tables verified.');
}
build().catch(e => {
  console.error(e.message.slice(0, 500));
  process.exitCode = 1;
});
