// useRolePermissions principal binding: offline, inert, synthetic accounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');
const stubs = path.join(here, 'stubs.js');

async function bundle(hookSource) {
  const hookFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'perm-hook-')), 'useRolePermissions.js');
  fs.writeFileSync(hookFile, hookSource);
  const entry = `
    import React from 'react';
    import useRolePermissions from ${JSON.stringify(hookFile)};
    export function Probe({ keys }) {
      const p = useRolePermissions();
      const a = globalThis.__perm.auth;
      globalThis.__perm.renders.push({ who: a.userProfile?.id ?? null, role: a.userProfile?.role ?? null, loading: p.loading, grants: Object.fromEntries(keys.map((k) => [k, p.hasPermission(k)])), ...(keys.includes('finance.regional_reports.view') ? {namedDecision: p.permissionsMap['finance.regional_reports.view']} : {}) });
      return null;
    }
    // The gate pattern used by #9/#10/#13: content mounts only for an allowed, loaded principal.
    function Content({ who }) { React.useEffect(() => { globalThis.__perm.mounts.push(who); }, [who]); return null; }
    export function Gate({ permission }) {
      const { userProfile } = globalThis.__perm.auth;
      const p = useRolePermissions();
      if (!userProfile || p.loading || !p.hasPermission(permission)) return null;
      return React.createElement(Content, { key: userProfile.id, who: userProfile.id + ':' + userProfile.role });
    }
    export { React }; export { createRoot } from 'react-dom/client'; export { act } from 'react';`;
  const out = await esbuild.build({
    stdin: { contents: entry, resolveDir: here, loader: 'jsx', sourcefile: 'entry.jsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
    logLevel: 'silent',
    plugins: [{ name: 'perm-stubs', setup(b) {
      b.onResolve({ filter: /contexts\/AuthContext$/ }, () => ({ path: stubs }));
      b.onResolve({ filter: /config\/clinicalAccess$/ }, () => ({ path: path.join(src, 'config/clinicalAccess.js') }));
      b.onResolve({ filter: /lib\/supabase$/ }, () => ({ path: 'permissions-db', namespace: 'fixture' }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        resolveDir: here, contents: `
          import { supabase as tables } from './stubs.js';
          export const supabase = {...tables, rpc(name) {
            if (name !== 'regional_finance_report_access') throw Error('Unexpected permission RPC');
            const state = globalThis.__perm;
            const id = state.auth.user.id;
            state.queries.push('regional_finance_report_access:' + id);
            return state.financeDecision(id);
          }};`,
      }));
      b.onResolve({ filter: /^(react|react-dom|scheduler)(\/.*)?$/ }, (a) => (a.importer.includes(`${path.sep}node_modules${path.sep}`) ? undefined : { path: req.resolve(a.path) }));
    } }],
  });
  const file = path.join(path.dirname(hookFile), 'bundle.mjs');
  fs.writeFileSync(file, out.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node']) Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });

const hookPath = path.join(src, 'hooks/useRolePermissions.js');
const current = await bundle(fs.readFileSync(hookPath, 'utf8'));
const baseRev = process.env.PERM_BASE_REV;
const base = baseRev ? await bundle(execFileSync('git', ['show', `${baseRev}:recovered-frontend/src/hooks/useRolePermissions.js`], { cwd: src, encoding: 'utf8' })) : null;

// Synthetic role table (shape only; not production grants).
const ROLE_ROWS = {
  regional_manager: [{ permission: 'performance:provider_view', enabled: true }, { permission: 'huddle:view', enabled: false }],
  staff: [{ permission: 'inventory:view', enabled: true }],
  admin: [{ permission: 'dashboard:executive_overview', enabled: false }],
  office_manager: [{ permission: 'finance.finance.view', enabled: true }],
};
const data = (extra = {}) => (table, column, value) => {
  if (extra[table]) return extra[table](column, value);
  if (table === 'role_permissions') return { data: ROLE_ROWS[value] || [], error: null };
  if (table === 'insurance_daily_reviewers') return { data: null, error: null };
  if (table === 'purchasing_record_admins') return { data: null, error: null };
  return { data: [], error: null };
};
const acct = (id, role, more = {}) => ({ user: { id, app_metadata: {} }, userProfile: { id, role, is_active: true, is_approved: true, status: 'Active', ...more }, loading: false });
const A = 'user-a'; const B = 'user-b';

async function session(mod, { component = 'Probe', props = { keys: ['performance:provider_view'] }, extra, hold, financeDecision = async () => ({data: false, error: null}) } = {}) {
  globalThis.__perm = { auth: { user: null, userProfile: null }, renders: [], mounts: [], queries: [], data: data(extra), hold, financeDecision };
  const { React, createRoot, act } = mod;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  const settle = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  const show = async (auth) => { globalThis.__perm.auth = auth; await act(async () => { root.render(React.createElement(mod[component], props)); }); };
  return {
    s: globalThis.__perm, settle,
    async as(auth, { wait = true } = {}) { await show(auth); if (wait) await settle(); },
    async done() { await act(async () => root.unmount()); c.remove(); },
  };
}
const leaked = (renders, who, key) => renders.filter((r) => r.who === who && r.grants[key] && !r.loading);
const grantedWhileLoading = (renders) => renders.filter((r) => r.loading && Object.values(r.grants).some(Boolean));

test('direct account switch: the new account never sees the previous account\'s grants', async () => {
  const t = await session(current);
  await t.as(acct(A, 'regional_manager'));
  const before = t.s.renders.length;
  await t.as(acct(B, 'staff'));
  const afterSwitch = t.s.renders.slice(before);
  assert.deepEqual(leaked(afterSwitch, B, 'performance:provider_view'), []);
  assert.equal(afterSwitch[0].loading, true, 'first render for B holds');
  assert.equal(afterSwitch.at(-1).loading, false);
  assert.ok(t.s.queries.includes('role_permissions:role=staff'));
  assert.deepEqual(grantedWhileLoading(t.s.renders), []);
  await t.done();
});

test('gate pattern: no page content mounts for the new account before its own permissions load', async () => {
  const t = await session(current, { component: 'Gate', props: { permission: 'performance:provider_view' } });
  await t.as(acct(A, 'regional_manager'));
  assert.deepEqual(t.s.mounts, ['user-a:regional_manager']);
  await t.as(acct(B, 'staff'));
  assert.deepEqual(t.s.mounts, ['user-a:regional_manager'], 'staff content never mounted');
  await t.as(acct(A, 'regional_manager'));
  assert.deepEqual(t.s.mounts, ['user-a:regional_manager', 'user-a:regional_manager']);
  await t.done();
});

test('same-user role change (promotion and demotion): holds, then uses only the new role', async () => {
  const t = await session(current);
  await t.as(acct(A, 'staff'));
  assert.equal(t.s.renders.at(-1).grants['performance:provider_view'], false);
  let mark = t.s.renders.length;
  await t.as(acct(A, 'regional_manager'));
  let seg = t.s.renders.slice(mark);
  assert.equal(seg[0].loading, true); assert.equal(seg[0].grants['performance:provider_view'], false);
  assert.equal(seg.at(-1).grants['performance:provider_view'], true);
  mark = t.s.renders.length;
  await t.as(acct(A, 'staff'));
  seg = t.s.renders.slice(mark);
  assert.deepEqual(seg.filter((r) => r.grants['performance:provider_view']), [], 'demotion revokes immediately');
  assert.equal(seg.at(-1).loading, false);
  await t.done();
});

test('same-user office change: permissions stay loaded and are not re-queried', async () => {
  const t = await session(current);
  await t.as(acct(A, 'office_manager', { office_id: 'office-1' }));
  const q = t.s.queries.length; const mark = t.s.renders.length;
  await t.as(acct(A, 'office_manager', { office_id: 'office-2' }));
  const seg = t.s.renders.slice(mark);
  assert.ok(seg.every((r) => !r.loading));
  assert.equal(t.s.queries.length, q);
  await t.done();
});

test('signed-in user and profile disagree: holds and grants nothing', async () => {
  const t = await session(current, { props: { keys: ['performance:provider_view', 'anything'] } });
  await t.as({ user: { id: B, app_metadata: {} }, userProfile: { id: A, role: 'super_admin', is_active: true, is_approved: true } });
  const last = t.s.renders.at(-1);
  assert.equal(last.loading, true);
  assert.deepEqual(Object.values(last.grants), [false, false]);
  assert.ok(!t.s.queries.some((x) => x.startsWith('role_permissions')));
  await t.done();
});

test('a late response for the previous account is discarded', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const t = await session(current, { hold: (table, col, value) => (table === 'role_permissions' && value === 'regional_manager' ? slow : null) });
  await t.as(acct(A, 'regional_manager'));
  assert.equal(t.s.renders.at(-1).loading, true);
  await t.as(acct(B, 'staff'));
  release(); await t.settle();
  const last = t.s.renders.at(-1);
  assert.equal(last.who, B); assert.equal(last.loading, false); assert.equal(last.grants['performance:provider_view'], false);
  await t.done();
});

test('existing grants and denials are unchanged', async () => {
  const keys = ['performance:provider_view', 'huddle:view', 'analytics:financial_view', 'dashboard:executive_overview', 'inventory:view', 'finance.finance.view', 'payroll.view', 'workflow.x', 'resources.directory.view', 'resources.inventory.assigned_scans'];
  const extra = {
    named_payroll_permissions: (c, v) => ({ data: v === A ? [{ permission: 'payroll.view' }] : [], error: null }),
    staff_workflow_grants: (c, v) => ({ data: v === B ? [{ permission: 'workflow.x' }] : [], error: null }),
  };
  const t = await session(current, { props: { keys }, extra });
  const final = async (auth) => { await t.as(auth); return t.s.renders.at(-1).grants; };
  const owner = await final(acct('owner', 'super_admin'));
  assert.ok(keys.filter((k) => k !== 'resources.inventory.assigned_scans').every((k) => owner[k]), 'owner gets everything role-based');
  const rm = await final(acct(A, 'regional_manager'));
  assert.equal(rm['performance:provider_view'], true);
  assert.equal(rm['analytics:financial_view'], true, 'regional default when no DB row');
  assert.equal(rm['huddle:view'], false, 'explicit DB denial overrides the regional default');
  assert.equal(rm['payroll.view'], true, 'named payroll grant kept');
  assert.equal(rm['dashboard:executive_overview'], false, 'executive overview is DB-only');
  const staff = await final(acct(B, 'staff'));
  assert.equal(staff['workflow.x'], true, 'staff workflow grant kept');
  assert.equal(staff['inventory:view'], true);
  assert.equal(staff['performance:provider_view'], false);
  assert.equal(staff['payroll.view'], false);
  const admin = await final(acct('admin-1', 'admin'));
  assert.equal(admin['analytics:financial_view'], true, 'admin default');
  assert.equal(admin['dashboard:executive_overview'], false);
  const res = await final({ user: { id: 'res-1', app_metadata: { nu_dashboard_resources: true } }, userProfile: { id: 'res-1', role: 'front_office', is_active: true, is_approved: true } });
  assert.equal(res['resources.directory.view'], true, 'personal Resources grant kept');
  assert.equal(res['resources.inventory.assigned_scans'], true);
  assert.equal(res['performance:provider_view'], false);
  await t.done();
});

test('a failed permission load fails closed for that account only', async () => {
  const t = await session(current, { extra: { role_permissions: () => ({ data: null, error: new Error('synthetic failure') }) } });
  const orig = console.error; console.error = () => {};
  try { await t.as(acct(A, 'office_manager')); } finally { console.error = orig; }
  const last = t.s.renders.at(-1);
  assert.equal(last.loading, false); assert.equal(last.grants['performance:provider_view'], false);
  await t.done();
});

test('signed out: not loading, nothing granted', async () => {
  const t = await session(current);
  await t.as({ user: null, userProfile: null });
  assert.deepEqual(t.s.renders.at(-1), { who: null, role: null, loading: false, grants: { 'performance:provider_view': false } });
  assert.deepEqual(t.s.queries, []);
  await t.done();
});

test('named regional Finance decisions remain bound to the signed-in subject', async () => {
  const key = 'finance.regional_reports.view';
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const t = await session(current, {props: {keys: [key]}, financeDecision: async id => {
    if (id === A) return {data: true, error: null};
    if (id === B) { await hold; return {data: false, error: null}; }
    return {data: null, error: new Error('Synthetic unavailable')};
  }});
  try {
    await t.as(acct(A, 'regional_manager'));
    assert.equal(t.s.renders.at(-1).namedDecision, true);
    const mark = t.s.renders.length;
    await t.as(acct(B, 'regional_manager'));
    assert.equal(t.s.renders.at(-1).loading, true);
    assert.equal(t.s.renders.at(-1).namedDecision, undefined);
    release(); await t.settle();
    assert.equal(t.s.renders.at(-1).namedDecision, false);
    assert.ok(t.s.renders.slice(mark).every(r => !r.grants[key]));
    await t.as(acct('unavailable', 'regional_manager'));
    assert.equal(t.s.renders.at(-1).namedDecision, null);
    assert.equal(t.s.renders.at(-1).grants[key], false);
    assert.deepEqual(t.s.queries.filter(x => x.startsWith('regional_finance_report_access:')), [
      'regional_finance_report_access:' + A, 'regional_finance_report_access:' + B,
      'regional_finance_report_access:unavailable',
    ]);
  } finally { release(); await t.done(); }
});

test('control: the unpatched hook evaluates the new account with the previous grants', { skip: !base && 'set PERM_BASE_REV to run' }, async () => {
  const t = await session(base);
  await t.as(acct(A, 'regional_manager'));
  const mark = t.s.renders.length;
  await t.as(acct(B, 'staff'));
  const n = leaked(t.s.renders.slice(mark), B, 'performance:provider_view').length;
  console.log(`# control: ${n} render(s) granted the staff account the previous account's permission`);
  assert.ok(n > 0);
  await t.done();
  const g = await session(base, { component: 'Gate', props: { permission: 'performance:provider_view' } });
  await g.as(acct(A, 'regional_manager')); await g.as(acct(B, 'staff'));
  console.log(`# control: content mounts ${JSON.stringify(g.s.mounts)}`);
  assert.ok(g.s.mounts.includes('user-b:staff'));
  await g.done();
});
