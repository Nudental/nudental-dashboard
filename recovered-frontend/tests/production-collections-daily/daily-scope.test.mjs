// ProductionCollectionsPanel daily mode keeps a supplied office list in scope:
// one office reads that office only; two or more (or an invalid entry) show
// unavailable with no request, since no authorized multi-office daily
// aggregate exists. Single-office and genuine all-office modes are unchanged.
// Offline, inert, synthetic: ascendApi is stubbed and records calls.
// Set PANEL_SRC to another recovered-frontend/src to run as a control.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.env.PANEL_SRC || path.resolve(here, '../../src');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');

const API_STUB = `
  const record = (name) => async (...args) => { globalThis.__calls.push([name, ...args]); return globalThis.__reply(name, args); };
  export const ascendApi = { getDailySummary: record('daily'), getProduction: record('production'), getCollections: record('collections') };`;
const plugin = { name: 'panel-stub', setup(b) {
  b.onResolve({ filter: /(^|\/)services\/ascendApi$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: API_STUB, loader: 'js' }));
} };
const out = await esbuild.build({
  stdin: { contents: "export { default as Panel } from './components/ProductionCollectionsPanel'; export { default as React } from 'react'; export { createRoot } from 'react-dom/client'; export { act } from 'react';",
    resolveDir: src, loader: 'jsx', sourcefile: 'entry.jsx' },
  bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
  nodePaths: [path.join(toolchain, 'node_modules'), path.resolve(src, '../node_modules')],
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' }, plugins: [plugin], logLevel: 'silent',
});
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pc-daily-')), 'entry.mjs');
fs.writeFileSync(file, out.outputFiles[0].text);

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/kpis' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });
const m = await import(pathToFileURL(file).href);

const A = 'loc-a-synthetic', B = 'loc-b-synthetic';
globalThis.__reply = (name) => (name === 'daily' ? { grossProduction: 0, netProduction: 0, totalCollections: 0 } : {});
async function render(props) {
  globalThis.__calls = [];
  const { React, createRoot, act, Panel } = m;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => { root.render(React.createElement(Panel, { mode: 'daily', date: '2026-11-02', ...props })); });
  for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const result = { calls: [...globalThis.__calls], text: c.textContent };
  await act(async () => root.unmount()); c.remove();
  return result;
}

test('daily mode: a supplied office list never widens to all offices', async () => {
  // One supplied office: that office only.
  let r = await render({ locationId: null, locationIds: [A] });
  assert.deepEqual(r.calls, [['daily', '2026-11-02', A]]);
  // Two supplied offices: no authorized daily aggregate, so unavailable and no request.
  r = await render({ locationId: null, locationIds: [A, B] });
  assert.deepEqual(r.calls, [], 'no all-office or per-office daily read');
  assert.match(r.text, /Unable to load production/, 'shown as unavailable, never as figures');
  // Empty or invalid lists are unavailable too.
  for (const ids of [[], [null], ['']]) {
    r = await render({ locationId: null, locationIds: ids });
    assert.deepEqual(r.calls, [], JSON.stringify(ids));
  }
  // Duplicates of one office still mean that office.
  r = await render({ locationIds: [A, A] });
  assert.deepEqual(r.calls, [['daily', '2026-11-02', A]]);
  // Unchanged: single-office by locationId, and genuine all-office (no list, null).
  r = await render({ locationId: B });
  assert.deepEqual(r.calls, [['daily', '2026-11-02', B]]);
  r = await render({ locationId: null });
  assert.deepEqual(r.calls, [['daily', '2026-11-02', null]]);
});
