// getReviewScope (services/rcmReview.js): office managers count only their
// profile office and assignment rows with all_offices === false, matching the
// backend resolver. Other roles are unchanged. Offline, inert, synthetic.
// Set REVIEW_SCOPE_SRC to another recovered-frontend/src to run as a control.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.env.REVIEW_SCOPE_SRC || path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const esbuild = createRequire(path.join(toolchain, 'package.json'))('esbuild');

// Each from() returns its own query; awaiting it asks globalThis.__db.
const STUB = `
  export const supabase = { from: (table) => {
    const q = { table, filters: [] };
    for (const op of ['select', 'eq', 'in', 'order']) q[op] = (...a) => { q.filters.push([op, ...a]); return q; };
    q.then = (r, j) => Promise.resolve(globalThis.__db(q)).then(r, j);
    return q;
  } };`;
const plugin = { name: 'scope-stub', setup(b) {
  b.onResolve({ filter: /(^|\/)lib\/supabase$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB, loader: 'js' }));
} };
const out = await esbuild.build({
  stdin: { contents: "export { getReviewScope } from './services/rcmReview';", resolveDir: src, loader: 'js' },
  bundle: true, write: false, format: 'esm', platform: 'neutral', plugins: [plugin], logLevel: 'silent',
});
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'review-scope-')), 'entry.mjs');
fs.writeFileSync(file, out.outputFiles[0].text);
const { getReviewScope } = await import(pathToFileURL(file).href);

const BRICK = '00000000-0000-4000-8000-000000000001';
const BARNEGAT = '00000000-0000-4000-8000-000000000002';
const EATONTOWN = '00000000-0000-4000-8000-000000000003';
const OFFICES = [{ id: BARNEGAT, name: 'Barnegat' }, { id: BRICK, name: 'Brick' }, { id: EATONTOWN, name: 'Eatontown' }];
const ok = { is_active: true, is_approved: true, status: 'Active' };

async function scope(profile, rows) {
  const reads = [];
  globalThis.__db = (q) => {
    reads.push(q);
    if (q.table === 'user_office_assignments') return { data: rows, error: null };
    if (q.table === 'staff_workflow_grants') return { data: [], error: null };
    if (q.table === 'offices') {
      const only = q.filters.find(([op]) => op === 'in')?.[2];
      return { data: OFFICES.filter((o) => !only || only.includes(o.id)), error: null };
    }
    throw new Error('unexpected table ' + q.table);
  };
  const r = await getReviewScope(profile);
  return { ids: r.offices.map((o) => o.id).sort(), reads };
}

const om = { id: 'u-om', role: 'office_manager', office_id: BRICK, ...ok };

test('office manager: explicit rows (all_offices false) join the primary office', async () => {
  assert.deepEqual((await scope(om, [{ office_id: BARNEGAT, all_offices: false }])).ids, [BRICK, BARNEGAT].sort());
  assert.deepEqual((await scope({ ...om, office_id: null }, [{ office_id: BARNEGAT, all_offices: false }, { office_id: EATONTOWN, all_offices: false }])).ids, [BARNEGAT, EATONTOWN].sort());
});

test('office manager: null, missing or non-boolean all_offices rows add nothing', async () => {
  for (const row of [{ office_id: BARNEGAT, all_offices: null }, { office_id: BARNEGAT }, { office_id: BARNEGAT, all_offices: 'false' }, { office_id: BARNEGAT, all_offices: 0 }]) {
    assert.deepEqual((await scope(om, [row])).ids, [BRICK], JSON.stringify(row));
  }
  const r = await scope({ ...om, office_id: null }, [{ office_id: BARNEGAT, all_offices: null }]);
  assert.deepEqual(r.ids, []);
  assert.ok(!r.reads.some((q) => q.table === 'offices'), 'no office read when nothing explicit remains');
});

test('office manager: a wildcard row grants neither all offices nor its own office', async () => {
  assert.deepEqual((await scope(om, [{ office_id: BARNEGAT, all_offices: true }])).ids, [BRICK]);
  assert.deepEqual((await scope(om, [{ office_id: null, all_offices: true }, { office_id: EATONTOWN, all_offices: false }])).ids, [BRICK, EATONTOWN].sort());
});

test('other roles unchanged: staff and regional managers keep existing row handling', async () => {
  const staff = { id: 'u-st', role: 'staff', office_id: BRICK, ...ok };
  assert.deepEqual((await scope(staff, [{ office_id: BARNEGAT, all_offices: null }])).ids, [BRICK, BARNEGAT].sort(), 'staff null row still counts');
  const rm = { id: 'u-rm', role: 'regional_manager', office_id: null, ...ok };
  assert.deepEqual((await scope(rm, [{ office_id: null, all_offices: true }])).ids, OFFICES.map((o) => o.id).sort(), 'regional wildcard still all offices');
  const inactive = { ...om, is_active: false };
  assert.deepEqual((await scope(inactive, [{ office_id: BARNEGAT, all_offices: false }])).ids, [], 'inactive denied');
});
