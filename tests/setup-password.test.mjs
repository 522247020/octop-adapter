import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

function script(name) {
  const url = new URL('../content/' + name + '.js', import.meta.url);
  return new Function('ctx', readFileSync(url, 'utf8'));
}
const runRead = script('setup-password-read');
const runCommit = script('setup-password-commit');
const key = 'octop.setup.password';
const statusPath = '/api/setup/status';
const primary = '/data/.octop/octop-login.txt';
const boxPath = '/lzcapp/var/data/.octop/octop-login.txt';

function gateway({ role = 'ADMIN', uid = 'admin', files = {}, method = 'GET', path = statusPath } = {}) {
  const flow = new Map();
  const store = new Map();
  const reads = [];
  const context = (status, body) => ({
    safe_uid: uid,
    request: { method, path },
    headers: { get: name => name === 'X-HC-User-Role' ? role : '' },
    fs: {
      exists: path => path in files,
      readText: (path, opts) => {
        reads.push({ path, opts });
        if (!(path in files)) throw new Error('ENOENT');
        return files[path];
      },
    },
    flow: { get: k => flow.get(k), set: (k, v) => flow.set(k, v) },
    persist: { get: k => store.get(k), set: (k, v) => store.set(k, v), del: k => store.delete(k) },
    status,
    body: { getJSON: () => structuredClone(body) },
  });
  return { store, reads, flow, read: () => runRead(context()), commit: (status = 200, body) => runCommit(context(status, body)) };
}

const open = { setup_required: true, wizard_password_required: true };
const done = { setup_required: false, wizard_password_required: true };
const password = 'Wq3-zT8p_Lm2vXc9Na0RbS4d';

test('an authenticated administrator reads the wizard password and commits it only while setup is open', () => {
  const g = gateway({ files: { [primary]: password + '\n' } });
  g.read();
  assert.deepEqual(g.flow.get(key), password);
  assert.equal(g.store.get(key), undefined);
  g.commit(200, open);
  assert.equal(g.store.get(key), password);
  assert.deepEqual(g.reads, [{ path: primary, opts: { max_bytes: 4096 } }]);
  g.commit(200, done);
  assert.equal(g.store.has(key), false);
});

test('members, anonymous requests, other methods and other routes never read the file', () => {
  for (const options of [
    { role: 'NORMAL' }, { uid: '' }, { method: 'POST' }, { path: '/api/setup/begin' },
  ]) {
    const g = gateway({ files: { [primary]: password }, ...options });
    g.read();
    assert.equal(g.flow.has(key), false);
    assert.equal(g.reads.length, 0);
  }
});

test('labeled cards and the mounted /lzcapp path are accepted, and read errors stay silent', () => {
  const labeled = gateway({ files: { [primary]: 'URL: https://octop1.box\nPassword: ' + password + '\n' } });
  labeled.read();
  assert.equal(labeled.flow.get(key), password);

  const mounted = gateway({ files: { [boxPath]: password } });
  mounted.read();
  assert.equal(mounted.flow.get(key), password);

  const unreadable = gateway();
  unreadable.read();
  assert.equal(unreadable.flow.has(key), false);
});

test('a failed response, a missing candidate or an unrelated status never stores the secret', () => {
  for (const status of [401, 500]) {
    const g = gateway({ files: { [primary]: password } });
    g.read();
    g.commit(status, open);
    assert.equal(g.store.has(key), false);
  }
  const missing = gateway();
  missing.read();
  missing.commit(200, open);
  assert.equal(missing.store.has(key), false);

  const member = gateway({ role: 'NORMAL', files: { [primary]: password } });
  member.read();
  member.commit(200, open);
  assert.equal(member.store.has(key), false);
});

test('the setup wizard password fills only the password step, once, and never submits', {
  skip: !(process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)) &&
    'Set CHROME_BIN to run the browser test.',
}, async t => {
  const chrome = process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
  const profile = mkdtempSync(join(tmpdir(), 'octop-setup-password-test-'));
  t.after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 4 }));
  const source = readFileSync(new URL('../content/setup-password.js', import.meta.url), 'utf8');
  const page = `<!doctype html><div id="root"></div><output id="result">pending</output><script>
const pause = ms => new Promise(r => setTimeout(r, ms));
const assert = (value, why) => { if (!value) throw new Error(why); };
const root = document.querySelector('#root');
let reads = 0, inputs = 0, clicks = 0;
const cred = '${password}';
const ctx = {safe_uid:'uid', request:{host:location.host}, persist:{async get(){ reads++; return reads < 2 ? undefined : cred; }}};
const inject = () => (async function(ctx) { ${source} })(ctx);
root.addEventListener('input', () => inputs++);
root.addEventListener('click', () => clicks++);
const route = path => { history.replaceState(null, '', path); ctx.request.path = path; };
(async () => {
  route('/login');
  root.innerHTML = '<input type="password" autocomplete="off">';
  inject(); await pause(200);
  assert(reads === 0, 'read the password outside /setup');
  route('/setup');
  root.innerHTML = '<div class="spinner"></div>';
  await pause(400);
  assert(reads === 0, 'read before the password step rendered');
  root.innerHTML = '<input type="password" autocomplete="off" class="ant-input">';
  await pause(1000);
  const input = () => root.querySelector('input');
  assert(input().value === cred, 'the wizard password was not filled');
  assert(inputs === 1 && clicks === 0, 'filled more than once or submitted the form');
  root.innerHTML = '<input type="password" autocomplete="new-password">';
  inject(); await pause(500);
  assert(input().value === '', 'filled the admin password field');
  root.innerHTML = '<input type="password" autocomplete="off" value="typed by the user">';
  const beforeReads = reads;
  inject(); await pause(500);
  assert(input().value === 'typed by the user', 'overwrote a typed password');
  assert(reads === beforeReads, 'read the password for an already filled field');
  ctx.safe_uid = '';
  root.innerHTML = '<input type="password" autocomplete="off">';
  inject(); await pause(500);
  assert(input().value === '', 'filled for an anonymous visitor');
  document.querySelector('#result').textContent = 'pass';
})().catch(err => document.querySelector('#result').textContent = err.message);
</script>`;
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const { stdout } = await promisify(execFile)(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-background-networking', '--user-data-dir=' + profile, '--virtual-time-budget=6000', '--dump-dom', url,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1], 'pass');
});
