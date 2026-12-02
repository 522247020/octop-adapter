import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const run = new Function('ctx', readFileSync(new URL('../content/lazycat-injects/file-bridge.js', import.meta.url), 'utf8'));
const appDomain = 'octop1.box.heiyu.space';

function intercept({ request = {}, headers = {}, uid = 'member' } = {}) {
  const incoming = new Headers({
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-Dest': 'empty',
    'Origin': 'https://' + appDomain,
    'Authorization': 'Bearer app-token',
    'Owner': 'other-user',
    'Cookie': 'platform=session',
    'If-None-Match': '*',
    ...headers,
  });
  let result;
  run({
    safe_uid: uid,
    params: { appDomain, boxDomain: 'box.heiyu.space' },
    request: { host: appDomain, method: 'PUT', path: '/__lazycat_file_bridge/My%20files/report.txt', ...request },
    headers: { get: name => incoming.get(name), del: name => incoming.delete(name) },
    response: { send: status => { result = { status }; } },
    proxy: { to: (origin, options) => { result = { origin, options, incoming }; } },
  });
  return result;
}

test('shared folder writes retain the Files session, owner and create precondition', () => {
  const { origin, options, incoming } = intercept();
  assert.equal(origin, 'https://file.box.heiyu.space');
  assert.equal(options.path, '/files/home/My%20files/report.txt');
  assert.equal(incoming.get('Owner'), 'other-user');
  assert.equal(incoming.get('Cookie'), 'platform=session');
  assert.equal(incoming.get('If-None-Match'), '*');
  assert.equal(incoming.has('Authorization'), false);
});

test('only authenticated same-origin file transfers reach Files', () => {
  assert.equal(intercept({uid: ''}).status, 403);
  assert.equal(intercept({request: {host: 'wrong.box.heiyu.space'}}).status, 403);
  assert.equal(intercept({request: {method: 'DELETE'}}).status, 405);
  assert.equal(intercept({headers: {'Sec-Fetch-Dest': 'document'}}).status, 403);
  assert.equal(intercept({headers: {'Sec-Fetch-Dest': 'script'}}).status, 403);
  assert.equal(intercept({headers: {'Sec-Fetch-Site': 'same-site'}}).status, 403);
  assert.equal(intercept({headers: {Origin: 'https://file.box.heiyu.space'}}).status, 403);
  assert.equal(intercept({request: {path: '/__lazycat_file_bridge/folder/%2e%2e/other'}}).status, 400);
  assert.equal(intercept({request: {path: '/__lazycat_file_bridge/%xx'}}).status, 400);
});

test('only an authenticated device administrator can modify setup', () => {
  const gate = new Function('ctx', readFileSync(new URL('../content/setup-access.js', import.meta.url), 'utf8'));
  function check(method, safe_uid, role) {
    let status = 200;
    gate({ request: { method }, safe_uid, headers: { get: name => name === 'X-HC-User-Role' ? role : '' }, response: { send: code => { status = code; } } });
    return status;
  }
  assert.equal(check('POST', 'admin', 'ADMIN'), 200);
  assert.equal(check('POST', 'member', 'NORMAL'), 403);
  assert.equal(check('POST', '', 'ADMIN'), 403);
  assert.equal(check('GET', 'member', 'NORMAL'), 200);
});
