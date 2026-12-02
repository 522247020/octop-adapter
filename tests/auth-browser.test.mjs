import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const chrome = process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
const file = new URL('../content/auth-login.js', import.meta.url);
const source = readFileSync(file, 'utf8');

test('return from a deep link, await native CAPTCHA, and keep credentials out of other views', {
  skip: !chrome && 'Set CHROME_BIN to run the browser test.',
}, async t => {
  const profile = mkdtempSync(join(tmpdir(), 'octop-login-test-'));
  t.after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 4 }));
  const page = `<!doctype html><div id="root"></div><output id="result">pending</output><script>
const card = '<div><img src="/logo_horizontal_dark.png" alt="Octop"><span><input type="text" class="octop-input"></span><span><input type="password" class="octop-input"></span><button class="octop-btn-primary" disabled>登录</button><button data-testid="login-forgot-password-toggle">忘记密码</button></div>';
const pause = () => new Promise(r => setTimeout(r, 100));
const assert = (value, why) => { if (!value) throw new Error(why); };
const root = document.querySelector('#root');
let reads = 0, clicks = 0, inputs = 0;
const cred = { id: 1, username: 'user', password: 'a saved password' };
const ctx = {safe_uid:'uid', request:{host:location.host, path:location.pathname}, persist:{async get(){ reads++; return cred; }}};
const inject = () => (async function(ctx) { ${source} })(ctx);
const route = path => { history.replaceState(null, '', path); ctx.request.path = path; };
const submit = () => root.querySelector('.octop-btn-primary');
root.addEventListener('click', e => { if (e.target === submit()) clicks++; });
root.addEventListener('input', () => inputs++);
(async () => {
  root.innerHTML = card;
  inject(); await pause();
  assert(reads === 0, 'read a credential on a deep link');
  route('/login');
  root.innerHTML = '<input type="password">';
  inject(); await pause();
  assert(reads === 0, 'read a credential before native login rendered');
  root.innerHTML = card; await pause();
  assert(root.querySelector('[type=text]').value === 'user', 'React username not filled');
  assert(root.querySelector('[type=password]').value === 'a saved password', 'React password not filled');
  assert(inputs === 2 && clicks === 0, 'submitted before captcha or failed to dispatch input');
  inject(); await pause();
  submit().disabled = false; await pause();
  assert(clicks === 1, 'native enabled button should submit exactly once');
  submit().disabled = true; await pause(); submit().disabled = false; await pause();
  assert(clicks === 1, 'retried after rejected native login');
  root.innerHTML = card; ctx.safe_uid = ''; const previousReads = reads;
  inject(); await pause(); assert(reads === previousReads, 'anonymous persist read');
  ctx.safe_uid = 'uid'; ctx.persist.get = async () => {
    route('/chat'); root.innerHTML = card; return cred;
  };
  inject(); await pause();
  assert(!root.querySelector('[type=password]').value, 'read completed after leaving login');
  document.querySelector('#result').textContent = 'pass';
})().catch(err => document.querySelector('#result').textContent = err.message);
</script>`;
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(req.url === '/chat' ? page : '');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/chat';
  const { stdout } = await promisify(execFile)(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-background-networking', '--user-data-dir=' + profile, '--virtual-time-budget=4000', '--dump-dom', url,
  ], { timeout: 20000 });
  assert.equal(stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1], 'pass');
});
