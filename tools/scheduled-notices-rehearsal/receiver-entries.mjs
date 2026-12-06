import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const names = {
  eod: 'eod-deadline-reminder',
  monthly: 'monthly-executive-digest',
  rcm: 'rcm-weekly-digest'
};

const eodDigest = '294a5ca8d7febfe5cb3c86c807465f04908f29de7e459d4839233e9b8f0b5d60';
const reviewedSets = [
  {
    eod: eodDigest,
    monthly: 'e68a7301012f58ffaa87a8bc3cc8c4d983bebde3f040f757ae447b89e00b1fe7',
    rcm: '2fa0e60b5f09c9b6042bbd3a0a7ce552ff9566021e811c6c3fee7dae3ef68287'
  },
  {
    eod: eodDigest,
    monthly: 'b6eaea46ac136bedb5d5257edc8953c81045e30f8b510688fb2b7c92f5c46c90',
    rcm: '86fe8a790ca620835d969da5690c778ff07e6a8769a1039814fd86ca77c67f8b'
  }
];

export function readTrackedSource(name) {
  assert(Object.values(names).includes(name));
  return readFile(new URL('../../recovered-frontend/supabase/functions/' + name + '/index.ts', import.meta.url), 'utf8');
}

// Validate the complete source snapshot before evaluating any registration.
export async function receiverEntries(receive, readSource = readTrackedSource) {
  const entries = {};
  const sources = {}, digests = {};
  for (const [kind, name] of Object.entries(names)) {
    sources[kind] = (await readSource(name)).replaceAll('\r\n', '\n');
    digests[kind] = createHash('sha256').update(sources[kind]).digest('hex');
  }
  assert(reviewedSets.some(set => Object.keys(names).every(kind => set[kind] === digests[kind])),
    'Unreviewed receiver source set');

  function forbidden() { throw Error('Provider unavailable in local rehearsal'); }
  for (const [kind, source] of Object.entries(sources)) {
    const signature = 'serve(async (req) => {';
    assert.equal(source.split(signature).length, 2);
    const withoutImports = source.replace(/^import\s+\{\s*(?:serve|createClient)\s*\}\s+from\s+["'][^"'\n]+["'];?\s*$/gm, '');
    const instrumented = withoutImports.replace(signature, signature + '\n return await localCanary(req);');
    assert.doesNotMatch(instrumented, /^\s*import\b/m);
    const context = vm.createContext({
      serve(callback) { if (entries[kind]) throw Error('Duplicate registration'); entries[kind] = callback; },
      localCanary: request => receive(kind, request),
      Deno: { env: { get() { return undefined; } } }, createClient: forbidden, fetch: forbidden,
      console: { log() {}, warn() {}, error() {} }
    }, { codeGeneration: { strings: false, wasm: false } });
    new vm.Script(stripTypeScriptTypes(instrumented), { filename: 'archived-' + kind + '.js' })
      .runInContext(context, { timeout: 1000 });
    assert.equal(typeof entries[kind], 'function');
  }
  // There is no matching checked-in payroll scheduler receiver. No claim about that implementation.
  entries.payroll = request => receive('payroll', request);
  return entries;
}
