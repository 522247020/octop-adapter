// Commit the wizard password only after Octop says setup is still open.
// Once an admin exists the stored value is removed, so the secret does not
// outlive the wizard.
const KEY = 'octop.setup.password';

try {
  if (!ctx.safe_uid || ctx.request.method !== 'GET' || ctx.request.path !== '/api/setup/status' ||
      ctx.status !== 200) return;
  const status = ctx.body.getJSON();
  if (!status || typeof status.setup_required !== 'boolean') return;
  if (!status.setup_required || status.wizard_password_required !== true) {
    ctx.persist.del(KEY);
    return;
  }
  const password = ctx.flow.get(KEY);
  if (typeof password === 'string' && password) ctx.persist.set(KEY, password);
} catch { /* A failed commit must leave native setup untouched. */ }
