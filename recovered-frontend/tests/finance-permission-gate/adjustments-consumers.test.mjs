// Financial Analytics shared consumers of production adjustments: the source's
// signed adjustments are shown as reported. Write-offs are a separate measure
// and never stand in for missing adjustments; a real 0 stays 0. Offline, inert,
// synthetic amounts only; every data call is answered by a local stub.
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
const compDir = path.join(src, 'pages/financial-analytics/components');
const toolchain = process.env.PW_TEST_NODE_MODULES;
if (!toolchain) throw new Error('PW_TEST_NODE_MODULES must name the pinned toolchain directory');
const req = createRequire(path.join(toolchain, 'package.json'));
const esbuild = req('esbuild');
const { JSDOM } = req('jsdom');
const stubs = path.join(here, 'stubs.jsx');
const frontendModules = path.resolve(src, '../node_modules');

// Data access, icons and buttons are stubs; the shared finance service, office
// constants and the component under test are real. Charts render as inert boxes.
const STUB = /(^|\/)ascendApi$|lib\/supabase$|components\/AppIcon$|components\/ui\/Button$/;
const plugin = { name: 'adj-stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.importer === stubs || a.importer.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
    if (a.path === 'recharts') return { path: 'recharts', namespace: 'charts' };
    if (STUB.test(a.path)) return { path: stubs };
    return undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'charts' }, () => ({
    resolveDir: here, loader: 'js',
    contents: `import React from 'react';
      const box = (props) => React.createElement('div', { 'data-chart': '' }, props?.children);
      export const LineChart = box, Line = box, BarChart = box, Bar = box, ScatterChart = box, Scatter = box, XAxis = box,
        YAxis = box, CartesianGrid = box, Tooltip = box, Legend = box, ResponsiveContainer = box, ReferenceLine = box,
        PieChart = box, Pie = box, Cell = box, AreaChart = box, Area = box, ComposedChart = box;`,
  }));
} };

async function bundle(file, source) {
  const out = await esbuild.build({
    stdin: { contents: `${source}\nexport { default as React } from 'react';\nexport { createRoot } from 'react-dom/client';\nexport { act } from 'react';`,
      resolveDir: compDir, loader: 'jsx', sourcefile: file },
    bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic', target: 'es2020',
    nodePaths: [path.join(toolchain, 'node_modules'), frontendModules],
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' }, plugins: [plugin], logLevel: 'silent',
  });
  const out2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fin-adj-')), 'c.mjs');
  fs.writeFileSync(out2, out.outputFiles[0].text);
  return import(pathToFileURL(out2).href);
}
const load = (name) => bundle(name, fs.readFileSync(path.join(compDir, name), 'utf8'));
const baseRev = process.env.FIN_BASE_REV;
const loadBase = (name) => bundle(name, execFileSync('git', ['show', `${baseRev}:recovered-frontend/src/pages/financial-analytics/components/${name}`], { cwd: src, encoding: 'utf8' }));

const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://inert.invalid/financial-analytics' });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'CustomEvent', 'localStorage']) {
  Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
delete globalThis.BroadcastChannel;
const NativeMC = globalThis.MessageChannel; const ports = [];
globalThis.MessageChannel = class extends NativeMC { constructor() { super(); ports.push(this.port1, this.port2); } };
test.after(() => { ports.forEach((p) => p.close()); dom.window.close(); });
const quiet = console.error; const warn = console.warn;

const BRICK_ID = '54626997-57c2-4934-8743-1dabb4d176f4';
const BARNEGAT_ID = '1c719b5b-fd77-4da8-a1b9-2209f1cea63e';
const COLL = { insuranceCollections: 60, patientCollections: 30, totalCollections: 90, source: 'sqlite' };
const OPTS = { paymentMethods: [], collectionStatuses: [] };

async function render(mod, props, prod, coll = COLL) {
  globalThis.__fin = { calls: [], reply: (name) => (
    name === 'ascendApi.getProduction' ? prod : name === 'ascendApi.getCollections' ? coll
      : name === 'ascendApi.getFinancialFilterOptions' ? OPTS : null) };
  console.error = () => {}; console.warn = () => {};
  const { React, createRoot, act } = mod;
  const c = document.createElement('div'); document.body.appendChild(c);
  const root = createRoot(c);
  try {
    await act(async () => { root.render(React.createElement(mod.default, props)); });
    for (let i = 0; i < 8; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const breakdown = [...c.querySelectorAll('table')].find((t) => /Adjustments/.test(t.querySelector('thead')?.textContent || ''));
    const rows = breakdown ? [...breakdown.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())) : [];
    return { text: c.textContent, rows, alert: c.querySelector('[role="alert"]')?.textContent || null, calls: globalThis.__fin.calls };
  } finally {
    await act(async () => root.unmount()); c.remove();
    console.error = quiet; console.warn = warn;
  }
}

// Codex's case: gross 120, net 100, write-offs -20, no separate adjustments field.
const WRITE_OFFS_ONLY = { grossProduction: 120, netProduction: 100, writeOffs: -20, source: 'sqlite' };
const CASES = [
  ['real zero', { grossProduction: 120, netProduction: 120, adjustments: 0, writeOffs: -20, source: 'sqlite' }, '$0.00'],
  ['negative (reduction)', { grossProduction: 120, netProduction: 100, adjustments: -20, writeOffs: -7, source: 'sqlite' }, '($20.00)'],
  ['positive (increase), not flipped', { grossProduction: 100, netProduction: 105, adjustments: 5, writeOffs: -7, source: 'sqlite' }, '$5.00'],
];
const DATES = { dateRange: { start: '2026-01-01', end: '2026-01-31' } };

const breakdown = await load('RevenueBreakdownTab.jsx');

test('revenue breakdown, one office: write-offs never stand in for missing adjustments', async () => {
  const r = await render(breakdown, { ...DATES, selectedOffices: [BRICK_ID], refreshKey: 0 }, WRITE_OFFS_ONLY);
  assert.match(r.alert || '', /unavailable|incomplete/i, 'missing adjustments are withheld as incomplete');
  assert.equal(r.rows.length, 0);
  assert.doesNotMatch(r.text, /\(\$20\.00\)/, 'the write-off amount is never displayed as an adjustment');
});

test('revenue breakdown, one office: zero, negative and positive adjustments are shown signed as reported', async () => {
  for (const [label, prod, cell] of CASES) {
    const r = await render(breakdown, { ...DATES, selectedOffices: [BRICK_ID], refreshKey: 0 }, prod);
    assert.equal(r.alert, null, label);
    assert.equal(r.rows.length, 1, label);
    assert.equal(r.rows[0][2], cell, `${label}: office row adjustments`);
    assert.equal(r.rows[0][3], `$${prod.netProduction.toFixed(2)}`, `${label}: net production unchanged`);
  }
});

test('revenue breakdown, two offices and all offices: per-office rows and the total stay signed; write-offs-only is withheld', async () => {
  for (const selectedOffices of [[BRICK_ID, BARNEGAT_ID], ['all']]) {
    const missing = await render(breakdown, { ...DATES, selectedOffices, refreshKey: 0 }, WRITE_OFFS_ONLY);
    assert.match(missing.alert || '', /unavailable|incomplete/i, JSON.stringify(selectedOffices));
    assert.doesNotMatch(missing.text, /\(\$20\.00\)/);
    for (const [label, prod, cell] of CASES) {
      const r = await render(breakdown, { ...DATES, selectedOffices, refreshKey: 0 }, prod);
      assert.equal(r.alert, null, label);
      const officeRows = r.rows.filter((row) => row[0] !== 'Total');
      assert.ok(officeRows.length >= 2, label);
      assert.ok(officeRows.every((row) => row[2] === cell), `${label}: ${JSON.stringify(officeRows.map((x) => x[2]))}`);
      const total = r.rows.find((row) => row[0] === 'Total');
      if (selectedOffices[0] === 'all') {
        const expected = prod.adjustments * officeRows.length;
        const fmt = `$${Math.abs(expected).toFixed(2)}`;
        assert.equal(total?.[2], expected < 0 ? `(${fmt})` : fmt, `${label}: total row`);
      }
    }
  }
});

test('revenue breakdown control: the unpatched component shows write-offs as adjustments and flips a positive one', { skip: !baseRev && 'set FIN_BASE_REV to run' }, async () => {
  const base = await loadBase('RevenueBreakdownTab.jsx');
  const r = await render(base, { ...DATES, selectedOffices: [BRICK_ID], refreshKey: 0 }, WRITE_OFFS_ONLY);
  assert.equal(r.rows[0]?.[2], '($20.00)', 'the defect: write-offs displayed as the adjustment');
  const p = await render(base, { ...DATES, selectedOffices: [BRICK_ID], refreshKey: 0 }, CASES[2][1]);
  assert.equal(p.rows[0]?.[2], '($5.00)', 'the defect: a positive adjustment shown as a reduction');
});

const summary = await load('StatisticalSummary.jsx');
const cardValue = (text) => (text.match(/Production Adjustments(.*?)From \/v2\/production\/summary/) || [])[1]?.trim() ?? null;

test('statistical summary: adjustments card is signed, a real 0 stays 0, write-offs never stand in', async () => {
  for (const selectedOffices of [['all'], [BRICK_ID], [BRICK_ID, BARNEGAT_ID]]) {
    const n = selectedOffices[0] === 'all' || selectedOffices.length === 1 ? 1 : selectedOffices.length;
    const missing = await render(summary, { ...DATES, selectedOffices, fetchVersion: 0 }, WRITE_OFFS_ONLY);
    assert.doesNotMatch(cardValue(missing.text) || '', /\$\d/, `${selectedOffices}: write-offs not shown as adjustments (${cardValue(missing.text)})`);
    for (const [label, prod] of CASES) {
      const r = await render(summary, { ...DATES, selectedOffices, fetchVersion: 0 }, prod);
      const v = prod.adjustments * n;
      const expected = v < 0 ? `($${Math.abs(v)})` : `$${v}`;
      assert.equal(cardValue(r.text), expected, `${selectedOffices}: ${label}`);
    }
  }
});

const chart = await load('ChartVisualization.jsx');
const comparison = (offices) => ({ data: { trendData: [] }, mode: 'comparison', appliedDateRange: { start: '2026-02-01', end: '2026-02-28' }, appliedOffices: offices });
const adjustmentsLine = (text) => (text.match(/Production Adjustments(\(?\$[\d,]+(?:\.\d+)?\)?)/) || [])[1] ?? null;

test('comparative panel: write-offs-only is withheld; zero, negative and positive adjustments are signed', async () => {
  for (const offices of [['all'], [BRICK_ID], [BRICK_ID, BARNEGAT_ID]]) {
    const n = offices.length > 1 ? offices.length : 1;
    const missing = await render(chart, comparison(offices), WRITE_OFFS_ONLY);
    assert.match(missing.text, /Verified financial data is unavailable/, JSON.stringify(offices));
    for (const [label, prod] of CASES) {
      const r = await render(chart, comparison(offices), prod);
      assert.doesNotMatch(r.text, /Verified financial data is unavailable/, label);
      const v = prod.adjustments * n;
      const line = adjustmentsLine(r.text);
      assert.ok(line !== null, `${label}: ${r.text.slice(0, 200)}`);
      assert.equal(line.startsWith('('), v < 0, `${label} ${JSON.stringify(offices)}: ${line}`);
      assert.equal(Number(line.replace(/[^\d.]/g, '')), Math.abs(v), `${label}: magnitude`);
    }
  }
});
