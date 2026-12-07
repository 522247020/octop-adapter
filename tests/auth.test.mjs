import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function script(name) {
  const url = new URL('../content/' + name + '.js', import.meta.url);
  return new Function('ctx', readFileSync(url, 'utf8'));
}
const runRequest = script('auth-request');
const runResponse = script('auth-response');
const login = '/api/auth/login';
const setup = '/api/setup/initial-admin';
const rotate = '/api/auth/change-password';
const invite = '/api/auth/invite/redeem';
const key = 'octop.login.v1';

function gateway() {
  const stores = new Map();
  function store(uid) {
    if (!stores.has(uid)) stores.set(uid, new Map());
    return stores.get(uid);
  }
  function start(uid, path, input, options = {}) {
    const headers = new Headers({ Origin: 'https://octop.test', ...options.headers });
    const ctx = {
      safe_uid: uid, request: { method: 'POST', path, host: 'octop.test', ...options.request },
      headers, body: { getJSON: () => structuredClone(input) }, flow: new Map(),
      base64: { decode: str => Buffer.from(str, 'base64').toString('utf8') },
      persist: { get: k => structuredClone(store(uid).get(k)), set: (k, v) => store(uid).set(k, structuredClone(v)) },
    };
    runRequest(ctx);
    return (status, output, responseUid = uid) => {
      runResponse({ ...ctx, safe_uid: responseUid, status, body: { getJSON: () => structuredClone(output) } });
    };
  }
  return { start, store };
}

const admin = { username: 'octop-admin', password: 'a long first password' };
const staff = { username: 'person@example.org', password: 'my second password' };
const adminUser = { username: 'octop-admin', id: 1, role: 'admin' };
const staffUser = { username: '员工', id: 27, role: 'user' };
const session = user => ({ access_token: 'native-access-token', token_type: 'Bearer', user });
function authHeader(user) {
  const payload = Buffer.from(JSON.stringify({ sub: String(user.id), uname: user.username })).toString('base64url');
  return { Authorization: 'Bearer header.' + payload + '.signature' };
}

test('initial admin and login learn credentials in separate platform-user stores after affirmative native responses', () => {
  const g = gateway();
  const finish = g.start('owner', setup, admin);
  assert.equal(g.store('owner').size, 0);
  finish(201, { ...adminUser, access_token: 'initial-access-token' });
  g.start('teammate', login, staff)(200, session(staffUser));
  assert.equal(g.store('owner').get(key)?.password, admin.password);
  assert.equal(g.store('teammate').get(key)?.username, staff.username);
  assert.equal(g.store('teammate').get(key)?.password, staff.password);
  assert.doesNotMatch(JSON.stringify([...g.store('teammate')]), /native-access-token/);
});

test('invite registration learns the new account only after a complete native response', () => {
  const g = gateway();
  const newbie = { username: 'newbie', password: 'generated account password' };
  const newbieUser = { username: 'newbie', id: 5, role: 'user' };
  const finish = g.start('invitee', invite, newbie);
  assert.equal(g.store('invitee').size, 0);
  finish(200, session(newbieUser));
  assert.equal(g.store('invitee').get(key)?.username, newbie.username);
  assert.equal(g.store('invitee').get(key)?.password, newbie.password);

  g.start('failed', invite, newbie)(400, { detail: 'invite expired' });
  g.start('partial', invite, newbie)(200, { token_type: 'Bearer', user: newbieUser });
  g.start('wrong-type', invite, newbie)(200, { access_token: 'token', token_type: 'Basic', user: newbieUser });
  assert.equal(g.store('failed').size, 0);
  assert.equal(g.store('partial').size, 0);
  assert.equal(g.store('wrong-type').size, 0);
});

test('reject anonymous, foreign, non-POST, wrong route, malformed, failed or incomplete MFA logins', () => {
  const g = gateway();
  const { start, store } = g;
  start('', setup, admin)(201, { ...adminUser, access_token: 'initial' });
  start('id', login, admin)(200, session(adminUser), '');
  start('id', login, admin, { headers: { Origin: 'https://elsewhere.test' } })(200, session(adminUser));
  start('id', login, admin, { request: { method: 'PUT' } })(200, session(adminUser));
  start('id', '/api/auth/mfa/verify', admin)(200, session(adminUser));
  start('id', login, { username: admin.username })(200, session(adminUser));
  start('id', login, admin)(401, session(adminUser));
  start('id', login, admin)(200, { mfa_required: true, mfa_token: 'pending' });
  start('id', login, admin)(200, { ...session(adminUser), mfa_required: true });
  start('id', login, admin)(200, { detail: 'invalid' });
  start('id', setup, admin)(201, { detail: 'wrong' });
  assert.equal(store('').size, 0);
  assert.equal(store('id').size, 0);
});

test('rotation follows the authenticated Octop account and resists delayed login responses', () => {
  const g = gateway();
  g.start('id', login, staff)(200, session(staffUser));
  const delayed = g.start('id', login, staff);
  const change = { old_password: staff.password, new_password: 'rotated password' };
  g.start('id', rotate, change, { headers: authHeader(adminUser) })(204);
  g.start('id', rotate, change)(204);
  g.start('id', rotate, change, { headers: authHeader(staffUser) })(401);
  assert.equal(g.store('id').get(key)?.password, staff.password);
  g.start('id', rotate, change, { headers: authHeader(staffUser) })(204);
  delayed(200, session(staffUser));
  assert.equal(g.store('id').get(key)?.password, change.new_password);
  assert.equal(g.store('id').get(key)?.username, staff.username);
});
