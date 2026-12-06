import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const migrations = new URL('../../recovered-frontend/supabase/migrations/', import.meta.url);
const jobs = [
  { kind: 'eod', schedule: '30 0 * * *', file: '20260329000000_eod_reminder_cron.sql',
    digest: '3d3342abd5b97ae6df5ceede393996df5e980a29a573d92d306d3b7d06dd8767' },
  { kind: 'monthly', schedule: '0 8 1 * *', file: '20260321000000_monthly_executive_email_cron.sql',
    digest: '660308f0ef5bd35fe05344f61da605cc1f24eef63277a30690ffdb49c2942063' },
  { kind: 'rcm', schedule: '0 13 * * 1', file: '20260307100000_rcm_weekly_digest_cron.sql',
    digest: '6ba1f8b7464abf18329b156719ca0349ce6b4cc888d5750b1bec1545af6bfc88' },
  { kind: 'payroll', schedule: '0 14 * * *' },
];

const payrollFixture = `SELECT net.http_post(
  url := current_setting('app.supabase_url') || '/local-payroll-fixture',
  headers := jsonb_build_object('Content-Type','application/json',
    'Authorization','Bearer ' || current_setting('app.supabase_anon_key')),
  body := '{}'::jsonb);`;

function replaceOne(input, pattern, value) {
  assert.equal([...input.matchAll(pattern)].length, 1, 'source binding drift');
  return input.replace(pattern, () => value);
}

export async function loadJobs(port) {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  return Promise.all(jobs.map(async job => {
    let original = payrollFixture;
    if (job.file) {
      const migration = (await readFile(new URL(job.file, migrations), 'utf8')).replaceAll('\r\n', '\n');
      assert.ok(migration.includes("'" + job.schedule + "'"), 'source schedule drift');
      const commands = [...migration.matchAll(/\$\$(\s*SELECT net\.http_post\([\s\S]*?\)\s*;?\s*)\$\$/g)];
      assert.equal(commands.length, 1, 'unexpected source command count');
      original = commands[0][1];
      assert.equal(createHash('sha256').update(original).digest('hex'), job.digest);
    }
    const authKey = job.kind === 'monthly' ? 'service_role_key' : 'supabase_anon_key';
    const auth = new RegExp("current_setting\\('app\\." + authKey + "'\\)", 'g');
    const bound = replaceOne(original, auth, "private.nu_notice_credential('" + job.kind + "')");
    const command = replaceOne(bound, /current_setting\('app\.supabase_url'\)\s*\|\|\s*'\/[a-zA-Z0-9_\-/]+'/g,
      "'http://127.0.0.1:" + port + "/notice/" + job.kind + "'");
    assert.doesNotMatch(command, /current_setting|https:\/\//);
    return { ...job, original, command };
  }));
}
