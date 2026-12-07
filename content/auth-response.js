// Commit the candidate only after Octop confirms the same operation.
const { method, path } = ctx.request;
if (!ctx.safe_uid || method !== 'POST') return;
try {
  const pending = ctx.flow.get('octop.candidate');
  if (!pending || pending.uid !== ctx.safe_uid) return;
  const key = 'octop.login.v1';
  const current = ctx.persist.get(key) || null;
  const previous = pending.previous;
  // A slow login response must not resurrect a password superseded by a change.
  if (current?.id !== previous?.id || current?.username !== previous?.username ||
      current?.password !== previous?.password) return;

  let id;
  if (path === '/api/auth/change-password' && ctx.status === 204 && current) {
    id = current.id;
  } else {
    const setup = path === '/api/setup/initial-admin' && ctx.status === 201;
    const login = path === '/api/auth/login' && ctx.status === 200;
    const invite = path === '/api/auth/invite/redeem' && ctx.status === 200;
    if (!setup && !login && !invite) return;
    const result = ctx.body.getJSON();
    if (typeof result?.access_token !== 'string' || !result.access_token ||
        result.mfa_required || result.mfa_token) return;
    if (setup && (result.role !== 'admin' || result.username !== pending.username.trim())) return;
    if ((login || invite) && (result.token_type !== 'Bearer' || !result.user?.username)) return;
    id = setup ? result.id : result.user.id;
    if (!Number.isSafeInteger(id) || id < 1) return;
  }
  ctx.persist.set(key, { id, username: pending.username, password: pending.password });
} catch { /* Storage failures must not alter the upstream response. */ }
