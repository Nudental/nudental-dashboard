import assert from 'node:assert/strict';
import test from 'node:test';
import { readTrackedSource, receiverEntries } from './receiver-entries.mjs';

const names = ['eod-deadline-reminder', 'monthly-executive-digest', 'rcm-weekly-digest'];
const dashboardOrigin = 'https://nudashboard.com';
const originalOrigin = 'https://nudentalr1699.builtwithrocket.new';

// The reviewed snapshots differ only in these two APP_URL constants.
function snapshotWithOrigin(sources, origin) {
  const changed = new Map(sources);
  for (const name of names.slice(1)) {
    const lines = sources.get(name).match(/^const APP_URL = "[^"\r\n]+";$/gm);
    assert.equal(lines?.length, 1);
    changed.set(name, sources.get(name).replace(lines[0], 'const APP_URL = "' + origin + '";'));
  }
  return changed;
}

test('register complete reviewed receiver snapshots and reject mixed or unknown source', async () => {
  const archived = new Map(await Promise.all(names.map(async name =>
    [name, (await readTrackedSource(name)).replaceAll('\r\n', '\n')])));
  const original = snapshotWithOrigin(archived, originalOrigin);
  const restored = snapshotWithOrigin(archived, dashboardOrigin);
  let received = 0;
  async function canary(kind) { received++; return kind; }
  for (const snapshot of [original, restored]) {
    const handlers = await receiverEntries(canary, name => snapshot.get(name));
    for (const kind of ['eod','monthly','rcm']) assert.equal(await handlers[kind]({}), kind);
  }
  assert.equal(received, 6);
  for (const [left, right] of [[original, restored], [restored, original]]) {
    const mixed = new Map(left); mixed.set(names[1], right.get(names[1]));
    await assert.rejects(receiverEntries(canary, name => mixed.get(name)), /Unreviewed receiver source set/);
  }
  for (const name of names) {
    const changed = new Map(restored); changed.set(name, restored.get(name) + '\n// source drift\n');
    await assert.rejects(receiverEntries(canary, n => changed.get(n)), /Unreviewed receiver source set/);
  }
  assert.equal(received, 6);
});
