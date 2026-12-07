// Capture one native operation. LazyCat discards ctx.flow after its response.
const { method, path, host } = ctx.request;
if (!ctx.safe_uid || method !== 'POST' ||
    !['/api/setup/initial-admin', '/api/auth/login', '/api/auth/change-password',
      '/api/auth/invite/redeem'].includes(path)) return;
const site = ctx.headers.get('Sec-Fetch-Site');
if (ctx.headers.get('Origin') !== 'https://' + host || (site && site !== 'same-origin')) return;

try {
  const body = ctx.body.getJSON();
  if (!body || typeof body !== 'object') return;
  const previous = ctx.persist.get('octop.login.v1') || null;
  let username = body.username;
  let password = body.password;
  if (path === '/api/auth/change-password') {
    // The 204 confirms Octop verified this bearer. Decode its subject only to
    // associate the successful change with the already remembered account.
    const bearer = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(ctx.headers.get('Authorization') || '');
    if (!previous || !bearer) return;
    const payload = bearer[2].replace(/-/g, '+').replace(/_/g, '/');
    const { sub } = JSON.parse(ctx.base64.decode(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    if (sub !== String(previous.id)) return;
    username = previous.username;
    password = body.new_password;
  }
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) return;
  ctx.flow.set('octop.candidate', { uid: ctx.safe_uid, previous, username, password });
} catch { /* Unreadable bodies or unavailable storage leave native auth in control. */ }
