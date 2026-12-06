import { sign, verify } from 'node:crypto';

const kinds = new Set(['eod', 'monthly', 'payroll', 'rcm']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;

export function validOccurrence(kind, instant) {
  return kinds.has(kind) && typeof instant === 'string' && timestamp.test(instant)
    && Number.isFinite(Date.parse(instant)) && new Date(instant).toISOString() === instant;
}

function canonical(kind, instant, id) {
  if (!validOccurrence(kind, instant) || !uuid.test(id)) throw Error('Invalid canary receipt identity');
  return Buffer.from(['nu-notice-canary-receipt-v1', kind, instant, id].join('\n'));
}

export function signedReceipt(key, kind, instant, id) {
  const message = canonical(kind, instant, id);
  return { id, signature: sign(null, message, key).toString('base64url') };
}

export function verifyReceipt(keys, kind, instant, receipt) {
  if (!receipt || typeof receipt.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(receipt.signature)) return false;
  try {
    return verify(null, canonical(kind, instant, receipt.id), keys.get(kind), Buffer.from(receipt.signature, 'base64url'));
  } catch { return false; }
}

// Autocommit here is deliberately independent of the dispatcher's queue transaction.
export async function admitOnce(client, kind, instant) {
  const inserted = await client.query(
    'INSERT INTO rehearsal.receiver_receipt(kind,scheduled_at) ' +
    'SELECT kind,scheduled_at FROM rehearsal.queue WHERE kind=$1 AND scheduled_at=$2 AND NOT cancelled ' +
    'ON CONFLICT DO NOTHING RETURNING id',
    [kind, instant]
  );
  if (inserted.rowCount) return { id: inserted.rows[0].id, first: true };
  const prior = await client.query(
    'SELECT id FROM rehearsal.receiver_receipt WHERE kind=$1 AND scheduled_at=$2', [kind, instant]
  );
  if (prior.rowCount !== 1) return null;
  return { id: prior.rows[0].id, first: false };
}
