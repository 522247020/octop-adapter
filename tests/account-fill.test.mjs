import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const chrome = process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
const source = readFileSync(new URL('../content/account-fill.js', import.meta.url), 'utf8');

test('fill generated credentials on registration forms and never submit', {
  skip: !chrome && 'Set CHROME_BIN to run the browser test.',
}, async t => {
  const profile = mkdtempSync(join(tmpdir(), 'octop-account-fill-test-'));
  t.after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 4 }));
  const page = `<!doctype html><div id="root"></div><output id="result">pending</output><script>
const form = (options = {}) => {
  const username = options.username ?? '<input class="ant-input">';
  const password = options.password ?? '<input type="password" autocomplete="new-password">';
  const email = options.email === false ? '' : '<input type="email" autocomplete="email">';
  const confirm = options.confirm === false ? '' : '<input type="password" autocomplete="new-password">';
  return '<form>' + username + email + password + confirm + '<button type="submit">创建</button></form>';
};
const pause = ms => new Promise(r => setTimeout(r, ms));
const assert = (value, why) => { if (!value) throw new Error(why); };
const root = document.querySelector('#root');
let inputs = 0, submits = 0, clicks = 0;
const ctx = {safe_uid:'m', request:{host:location.host, path:location.pathname}};
const inject = () => (async function(ctx) { ${source} })(ctx);
const route = path => { history.replaceState(null, '', path); ctx.request.path = path; };
document.addEventListener('input', () => inputs++);
document.addEventListener('submit', event => { submits++; event.preventDefault(); });
root.addEventListener('click', event => { if (event.target.tagName === 'BUTTON') clicks++; });
const username = () => root.querySelector('form input:not([type=password]):not([type=email])');
const passwords = () => [...root.querySelectorAll('form input[autocomplete=new-password]')];
const assertGenerated = () => {
  const fields = passwords();
  assert(fields.length === 2, 'expected password and confirmation');
  assert(fields[0].value === fields[1].value, 'passwords differ');
  assert(fields[0].value.length >= 8, 'password too short');
  assert(/[A-Za-z]/.test(fields[0].value) && /[0-9]/.test(fields[0].value), 'password needs a letter and a digit');
};
(async () => {
  inject(); await pause(200);
  route('/setup');
  root.innerHTML = '<form><input type="password" autocomplete="off"></form>';
  await pause(300);
  assert(root.querySelector('[autocomplete=off]').value === '', 'filled the wizard password field');

  root.innerHTML = form();
  await pause(800);
  assert(username().value === 'm', 'setup admin username not filled from the platform user');
  assertGenerated();
  assert(inputs === 3, 'setup admin fields did not receive input events');
  assert(submits === 0 && clicks === 0, 'submitted the setup admin form');

  root.innerHTML = '<form><input type="password" autocomplete="new-password"></form>';
  inject(); await pause(500);
  assert(root.querySelector('[autocomplete=new-password]').value === '', 'filled a model/API-key form');

  root.innerHTML = form({ username: '<input type="text" autocomplete="username">' });
  route('/invite');
  await pause(800);
  assert(username().value === 'm', 'invite username not filled');
  assertGenerated();
  assert(submits === 0 && clicks === 0, 'submitted the invite form');

  root.innerHTML = form({ username: '<input type="text" autocomplete="username" value="typed">' });
  inject(); await pause(400);
  assert(username().value === 'typed', 'overwrote a typed username');
  assert(passwords().every(input => input.value), 'did not fill around a typed username');

  ctx.safe_uid = '';
  root.innerHTML = form({ username: '<input type="text" autocomplete="username">' });
  inject(); await pause(300);
  assert(username().value === '', 'filled for an anonymous visitor');

  ctx.safe_uid = 'm';
  route('/chat');
  root.innerHTML = form({ username: '<input type="text" autocomplete="username">' });
  inject(); await pause(300);
  assert(username().value === '', 'filled a settings form outside registration');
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
    '--disable-background-networking', '--user-data-dir=' + profile, '--virtual-time-budget=8000', '--dump-dom', url,
  ], { timeout: 30000 });
  assert.equal(stdout.match(/<output id="result">([^<]*)<\/output>/)?.[1], 'pass');
});
