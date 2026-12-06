import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const {
  chromium
} = await import(pathToFileURL(process.env.PR8_PLAYWRIGHT).href);
const adaptedDir = process.env.PR8_OUT;
const metadata = JSON.parse(fs.readFileSync(adaptedDir + '.otp-release.json'));
assert.equal(metadata.entrySha, '77bdbf8701190b1bf3ed4765732e00727b295a1158747d40c896ed2886c904f9');
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
const worker = spawn(process.env.NU_OTP_TEST_PYTHON, ['-B', process.env.NU_OTP_TEST_WORKER], {
  stdio: ['pipe', 'pipe', 'inherit']
});
const answers = createInterface({
  input: worker.stdout
})[Symbol.asyncIterator]();
async function exchange(r) {
  worker.stdin.write(JSON.stringify(r) + '\n');
  const answer = await answers.next();
  assert.equal(answer.done, false);
  return JSON.parse(answer.value);
}
assert.equal((await import('node:crypto')).createHash('sha256').update(fs.readFileSync(path.join(adaptedDir, metadata.entry))).digest('hex'), metadata.entrySha);
const APP = 'http://127.0.0.1:37737';
const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, sid, n = 0) => `${b64url({
  alg: 'none'
})}.${b64url({
  sub,
  session_id: sid,
  role: 'authenticated',
  aud: 'authenticated',
  exp: 4102444800,
  iat: 1700000000 + n
})}.inert`;
const claims = t => {
  try {
    return JSON.parse(Buffer.from(t.split('.')[1], 'base64url'));
  } catch {
    return null;
  }
};
const A = '00000000-0000-4000-8000-000000000001';
const sessionFor = (sub, sid) => ({
  access_token: jwt(sub, sid),
  refresh_token: `inert-${sub}-${sid}`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 4102444800,
  user: {
    id: sub,
    aud: 'authenticated',
    email: `${sub}@inert.invalid`
  }
});
const profile = (id, must) => ({
  id,
  email: `${id}@inert.invalid`,
  full_name: 'Inert',
  username: 'inert',
  role: 'staff',
  office_id: null,
  status: 'Active',
  is_active: true,
  is_approved: true,
  must_change_password: must,
  profile_photo_url: null,
  phone: null,
  phone_number: null,
  phone_verified: false,
  job_title: null,
  theme: null,
  has_executive_view: false,
  created_at: '2026-01-01T00:00:00Z'
});
const STORAGE_KEY = 'sb-siwtadgdqtvxoztnxzhx-auth-token';
async function run(dir, scenario) {
  const browser = await chromium.launch({
    executablePath: process.env.PR8_CHROME,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking']
  });
  const context = await browser.newContext({
    serviceWorkers: 'block'
  });
  await context.routeWebSocket('**/*', ws => ws.close());
  context.setDefaultTimeout(8500);
  const requests = [];
  await exchange({
    operation: 'reset'
  });
  await exchange({
    operation: 'mode',
    value: scenario.mode
  });
  const boundary = {
    check: 0,
    send: 0,
    verify: 0,
    bodyStatus: [],
    browserErrors: [],
    realNetwork: 0
  };
  const profiles = new Map([[A, {
    ...profile(A, false),
    role: scenario.mode === 'exempt' ? 'regional_manager' : 'staff'
  }]]);
  await context.route('**/*', async route => {
    const r = route.request();
    const url = new URL(r.url());
    if (url.origin === APP) {
      let p = url.pathname === '/' || !path.extname(url.pathname) ? '/index.html' : url.pathname;
      if (p === '/recover-account') p = '/recover-account.html';
      const file = path.join(dir, p);
      assert(path.resolve(file).startsWith(path.resolve(dir) + path.sep));
      if (!fs.existsSync(file)) return route.fulfill({
        status: 404,
        body: ''
      });
      const type = {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.json': 'application/json',
        '.png': 'image/png',
        '.ico': 'image/x-icon'
      }[path.extname(file)] || 'application/octet-stream';
      return route.fulfill({
        status: 200,
        body: fs.readFileSync(file),
        contentType: type
      });
    }
    const token = (r.headers().authorization || '').replace(/^Bearer /, '');
    const c = claims(token);
    const rec = {
      method: r.method(),
      host: url.host,
      path: url.pathname,
      search: decodeURIComponent(url.search),
      sub: c?.sub ?? null,
      sid: c?.session_id ?? null
    };
    requests.push(rec);
    const cors = {
      'access-control-allow-origin': r.headers().origin || APP,
      'access-control-allow-credentials': 'true',
      vary: 'Origin'
    };
    const json = (status, body) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
      headers: cors
    });
    if (r.method() === 'OPTIONS') return route.fulfill({
      status: 204,
      headers: {
        ...cors,
        'access-control-allow-headers': r.headers()['access-control-request-headers'] || '*',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
      }
    });
    if (url.host === 'siwtadgdqtvxoztnxzhx.supabase.co') {
      if (['PUT','PATCH','DELETE'].includes(r.method())) return json(405,{error:'read_only_test'});
      if (url.pathname === '/auth/v1/user') {
        if (!c) return json(401, {
          code: 'bad_jwt',
          msg: 'invalid JWT'
        });
        return json(200, {
          id: c.sub,
          aud: 'authenticated',
          email: `${c.sub}@inert.invalid`
        });
      }
      if (url.pathname === '/rest/v1/user_profiles') {
        const id = /id=eq\.([^&]+)/.exec(rec.search)?.[1];
        const row = profiles.get(id);
        const one = (r.headers().accept || '').includes('vnd.pgrst.object');
        if (!c || !row || id !== c.sub) return one ? json(406, {
          code: 'PGRST116',
          message: '0 rows'
        }) : json(200, []);
        return json(200, one ? row : [row]);
      }
      if (url.pathname.startsWith('/rest/v1/')) return json(200, []);
      return json(200, {});
    }
    const op = {
      '/v2/auth/check-trusted-device': 'check',
      '/v2/auth/send-login-otp': 'send',
      '/v2/auth/verify-login-otp': 'verify'
    }[url.pathname];
    if (op && r.method() === 'POST') {
      assert.equal(url.origin, 'https://api.nudashboard.com');
      assert.equal(c?.sub, A);
      assert.equal(c?.session_id, 'offline-pr11');
      boundary[op]++;
      const action = {
        operation: op
      };
      if (op === 'verify') {
        const body = JSON.parse(r.postData());
        assert.equal(body.otp_code, '031249');
        action.code = body.otp_code;
      }
      const v = await exchange(action);
      boundary.bodyStatus.push({
        op,
        status: v.status,
        reason: v.body.reason || v.body.error || null
      });
      return json(v.status, v.body);
    }
    return json(200, {});
  });
  const page = await context.newPage();
  page.on('pageerror', e => boundary.browserErrors.push(e.name));
  if (scenario.session) await page.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.setItem(k, v);
      sessionStorage.setItem('__seeded', '1');
    }
  }, [STORAGE_KEY, JSON.stringify(scenario.session)]);
  try {
    await page.goto(APP + scenario.path, {
      waitUntil: 'load'
    });
    await scenario.drive(page, boundary);
  } catch (err) {
    const state = await page.evaluate(() => ({
      path: location.pathname,
      form: !!document.querySelector('input[type=password]'),
      changed: document.body.innerText.includes('sign-in changed'),
      expired: document.body.innerText.includes('Expired'),
      success: document.body.innerText.includes('Password Updated')
    })).catch(() => ({}));
    throw Error(JSON.stringify({
      state,
      errorClass: err.name,
      requestMethods: requests.filter(x => ['PUT', 'PATCH'].includes(x.method)).map(x => x.method)
    }));
  } finally {
    await browser.close();
  }
  assert.equal(requests.filter(x => ['PUT', 'PATCH', 'DELETE'].includes(x.method)).length, 0);
  assert.equal(boundary.browserErrors.length, 0);
  return boundary;
}
const settings = p => p.getByPlaceholder('Enter new password', {
  exact: true
});
const scenarios = {
  exempt: {
    mode: 'exempt',
    drive: async (p, b) => {
      await settings(p).waitFor();
      assert.equal(b.check, 1);
      assert.equal(b.send, 0);
    }
  },
  outage_retry: {
    mode: 'outage',
    drive: async (p, b) => {
      await p.getByRole('heading', {
        name: 'Verification unavailable'
      }).waitFor();
      assert.equal(await settings(p).count(), 0);
      assert.equal(b.send, 0);
      await exchange({
        operation: 'mode',
        value: 'exempt'
      });
      await p.getByRole('button', {
        name: 'Retry verification'
      }).click();
      await settings(p).waitFor();
      assert.deepEqual(b.bodyStatus.map(x => x.status), [503, 200]);
    }
  },
  manual_challenge: {
    mode: 'challenge',
    drive: async (p, b) => {
      await p.getByRole('heading', {
        name: 'Verify Your Identity'
      }).waitFor();
      assert.equal(new URL(p.url()).pathname, '/otp-challenge');
      assert.equal(b.send, 0);
      await p.getByRole('button', {
        name: 'Send Code',
        exact: true
      }).click();
      await p.getByText(/Enter the code sent to/).first().waitFor();
      const inp = p.locator('input[type=tel]');
      assert.equal(await inp.count(), 6);
      for (let i = 0; i < 6; i++) await inp.nth(i).fill('031249'[i]);
      const cb = p.locator('input[type=checkbox]');
      if (await cb.isChecked()) await cb.uncheck();
      await p.getByRole('button', {
        name: 'Verify Code',
        exact: true
      }).click();
      await p.waitForURL(url => !['/otp-challenge', '/login'].includes(url.pathname));
      assert.equal(b.send, 1);
      assert.equal(b.verify, 1);
      assert(b.bodyStatus.every(x => x.status === 200));
    }
  }
};
let results = {};
try {
  for (const [name, scenario] of Object.entries(scenarios)) {
    try {
      results[name] = await run(adaptedDir, {
        ...scenario,
        path: '/settings',
        session: sessionFor(A, 'offline-pr11')
      });
    } catch (e) {
      results[name] = {
        error: e.message
      };
    }
  }
} finally {
  const done = once(worker, 'close');
  worker.stdin.end();
  await done;
}
console.log(JSON.stringify(results));
if (Object.values(results).some(x => x.error)) process.exitCode = 1;
