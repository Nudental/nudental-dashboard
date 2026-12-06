import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const tracked = {
  eod: ['eod-deadline-reminder', '294a5ca8d7febfe5cb3c86c807465f04908f29de7e459d4839233e9b8f0b5d60'],
  monthly: ['monthly-executive-digest', 'e68a7301012f58ffaa87a8bc3cc8c4d983bebde3f040f757ae447b89e00b1fe7'],
  rcm: ['rcm-weekly-digest', '2fa0e60b5f09c9b6042bbd3a0a7ce552ff9566021e811c6c3fee7dae3ef68287']
};

// Exercise the actual archived registration, inserting only the candidate canary boundary
// in memory. All imported runtime clients are disabled. Original files remain untouched.
export async function receiverEntries(receive) {
  const entries = {};
  function forbidden() { throw Error('Provider unavailable in local rehearsal'); }
  for (const [kind, [name, digest]] of Object.entries(tracked)) {
    const url = new URL('../../recovered-frontend/supabase/functions/' + name + '/index.ts', import.meta.url);
    const source = (await readFile(url, 'utf8')).replaceAll('\r\n', '\n');
    assert.equal(createHash('sha256').update(source).digest('hex'), digest);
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
