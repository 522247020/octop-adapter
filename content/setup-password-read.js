// Octop writes the one-time wizard password to <OCTOP_HOME>/octop-login.txt
// (mounted at /data/.octop). lzcinit runs inside the service container, so the
// request inject can read it before the wizard status check reaches Octop.
// Only a LazyCat administrator may complete setup, so only that user keeps it.
const KEY = 'octop.setup.password';
const PREFIX = 'Password:';
const CANDIDATES = [
  '/data/.octop/octop-login.txt',
  '/data/octop-login.txt',
  '/lzcapp/var/data/.octop/octop-login.txt',
  '/lzcapp/var/data/octop-login.txt',
];

function parsePassword(text) {
  if (typeof text !== 'string') return '';
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    const label = line.trim();
    if (label.startsWith(PREFIX)) {
      const value = label.slice(PREFIX.length).trim();
      if (value) return value;
    }
  }
  for (const line of lines) {
    const value = line.trim();
    if (value) return value;
  }
  return '';
}

try {
  if (!ctx.safe_uid || ctx.request.method !== 'GET' || ctx.request.path !== '/api/setup/status') return;
  if (ctx.headers.get('X-HC-User-Role') !== 'ADMIN') return;
  if (!ctx.fs || typeof ctx.fs.readText !== 'function') return;

  for (const path of CANDIDATES) {
    try {
      if (!ctx.fs.exists(path)) continue;
      const password = parsePassword(ctx.fs.readText(path, { max_bytes: 4096 }));
      // Keep the value one short line; /data must never hold anything else.
      if (password && password.length <= 512 && !/[\x00-\x1f\x7f]/.test(password)) {
        ctx.flow.set(KEY, password);
        return;
      }
    } catch { /* Try the next layout; a read failure must not break setup. */ }
  }
} catch { /* Missing fs support or storage leaves the manual instructions in place. */ }
