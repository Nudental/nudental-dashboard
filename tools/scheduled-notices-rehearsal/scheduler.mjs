import assert from 'node:assert/strict';
import { verifyReceipt } from './receipts.mjs';
import { setTimeout as wait } from 'node:timers/promises';
import { CronExpressionParser } from 'cron-parser';

function isDue(expression, clock) {
  const preceding = new Date(clock.getTime() - 1);
  return CronExpressionParser.parse(expression, { currentDate: preceding, tz: 'UTC' })
    .next().getTime() === clock.getTime();
}

export async function setupOccurrence(client, kind, stamp) {
  await client.query("SELECT set_config('rehearsal.kind',$1,true), set_config('rehearsal.scheduled_at',$2,true)", [kind, stamp]);
}

// The timer runs on the OS. Only its calendar input is accelerated.
export async function tick(client, clock) {
  await wait(5);
  const { rows: jobs } = await client.query('SELECT kind,schedule FROM rehearsal.job WHERE active ORDER BY kind');
  for (const job of jobs) {
    if (!isDue(job.schedule, clock)) continue;
    await client.query('BEGIN');
    try {
      // Recheck under a row lock so a concurrent stop cannot enqueue later from a stale job list.
      const current = await client.query('SELECT command FROM rehearsal.job WHERE kind = $1 AND active FOR SHARE', [job.kind]);
      if (current.rowCount) {
        await setupOccurrence(client, job.kind, clock.toISOString());
        await client.query(current.rows[0].command);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
}

export async function drain(client, receiver, verificationKeys) {
  let sent = 0;
  for (;;) {
    await client.query('BEGIN');
    try {
      const { rows } = await client.query(
        'SELECT id,kind,bearer,scheduled_at FROM rehearsal.queue WHERE NOT acknowledged AND NOT cancelled ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED'
      );
      if (!rows.length) {
        await client.query('COMMIT');
        return sent;
      }
      const [row] = rows;
      const instant = row.scheduled_at.toISOString();
      const reply = await receiver.send(row.kind, row.bearer, instant);
      assert.equal(reply.status, 204);
      assert.equal(reply.mode, 'canary');
      assert.ok(verifyReceipt(verificationKeys, row.kind, instant, reply.receipt), 'Unauthenticated canary receipt');
      await client.query('UPDATE rehearsal.queue SET acknowledged = true, bearer = NULL WHERE id = $1', [row.id]);
      await client.query('COMMIT');
      sent++;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
}
