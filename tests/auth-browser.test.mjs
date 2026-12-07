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

test('fill the login form after a client-side route and never submit it', {
  skip: !chrome && 'Set CHROME_BIN to run the browser test.',
}, async t => {
  const profile = mkdtempSync(join(tmpdir(), 'octop-login-test-'));
  t.after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 4 }));
  const page = `<!doctype html><div id="root"></div><output id="result">pending</output><script>
const card = (user = '', pass = '') => '<div><img src="/logo_horizontal_dark.png" alt="Octop"><span><input value="' + user + '" class="octop-input"></span><span><input type="password" value="' + pass + '" class="octop-input"></span><button class="octop-btn-primary" disabled>登录</button><button data-testid="login-forgot-password-toggle">忘记密码</button></div>';
const pause = ms => new Promise(r => setTimeout(r, ms));
const assert = (value, why) => { if (!value) throw new Error(why); };
const root = document.querySelector('#root');
let reads = 0, clicks = 0, inputs = 0;
const cred = { id: 1, username: 'user', password: 'a saved password' };
const ctx = {safe_uid:'uid', request:{host:location.host, path:location.pathname}, persist:{async get(){ reads++; return cred; }}};
const inject = () => (async function(ctx) { ${source} })(ctx);
const route = path => { history.replaceState(null, '', path); ctx.request.path = path; };
const submit = () => root.querySelector('.octop-btn-primary');
const usernameField = () => root.querySelector('input.octop-input:not([type=password])');
const passwordField = () => root.querySelector('input.octop-input[type=password]');
root.addEventListener('click', e => { if (e.target === submit()) clicks++; });
root.addEventListener('input', () => inputs++);
(async () => {
  root.innerHTML = card();
  inject(); await pause(200);
  assert(reads === 0, 'read a credential on a non-login view');
  route('/login');
  await pause(800);
  assert(usernameField().value === 'user', 'React username not filled');
  assert(passwordField().value === 'a saved password', 'React password not filled');
  assert(inputs === 2, 'input events were not dispatched');
  assert(clicks === 0, 'submitted before the user could complete the CAPTCHA');
  submit().disabled = false; await pause(400);
  assert(clicks === 0, 'submitted after the native button enabled');

  root.innerHTML = card('typed user', 'typed password');
  const beforeReads = reads;
  inject(); await pause(500);
  assert(usernameField().value === 'typed user', 'overwrote a typed username');
  assert(passwordField().value === 'typed password', 'overwrote a typed password');
  assert(reads === beforeReads, 'read a credential for an already filled form');

  ctx.safe_uid = '';
  root.innerHTML = card();
  inject(); await pause(300);
  assert(passwordField().value === '', 'filled for an anonymous visitor');

  ctx.safe_uid = 'uid';
  ctx.persist.get = async () => { route('/chat'); root.innerHTML = card(); return cred; };
  inject(); await pause(500);
  assert(passwordField().value === '', 'read completed after leaving login');
  document.querySelector('#result').textContent = 'pass';
})().catch(err => document.querySelector('#result').textContent = err.message);
</script>`;
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(page);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/chat';
  const { stdout } = await promisify(execFile)(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-background-networking', '--user-data-dir=' + profile, '--virtual-time-budget=6000', '--dump-dom', url,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1], 'pass');
});
