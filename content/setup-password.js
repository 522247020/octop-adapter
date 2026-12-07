// The app shell is served at "/" and AuthGuard reaches the BrowserRouter's
// /setup route with a client-side navigate(), so this inject has to live on
// the shell too and wait for that navigation. Refresh at /setup also works.
if (!ctx.safe_uid || !window.isSecureContext || location.host !== ctx.request.host ||
    window.self !== window.top) return;

// lzcinit may re-run this inject on every client-side route change. One
// document only needs one waiter; it also handles the /setup navigation.
const GUARD = '__lzcOctopSetupFill';
if (window[GUARD]) return;
window[GUARD] = true;

function onSetup() {
  return location.pathname === '/setup';
}

const KEY = 'octop.setup.password';
const PATIENCE = 60000;

// The wizard's bootstrap input is the only password field with
// autoComplete="off"; the admin step uses autocomplete="new-password" and the
// database step omits the attribute, so neither is ever filled.
function passwordInput() {
  return document.getElementById('root')?.querySelector('input[autocomplete="off"][type="password"]') || null;
}

function setReactValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

let done = false;
let busy = false;
let password;
const deadline = Date.now() + PATIENCE;

function stop() {
  done = true;
  window[GUARD] = false;
  observer.disconnect();
  clearInterval(timer);
}

async function update() {
  if (done || busy) return;
  busy = true;
  try {
    // Stay armed on the app shell: AuthGuard may client-navigate to /setup.
    if (!onSetup()) {
      if (Date.now() > deadline) stop();
      return;
    }
    const input = passwordInput();
    if (!input) {
      if (Date.now() > deadline) stop();
      return;
    }
    // Never overwrite what the administrator typed or the browser filled.
    if (input.value || input.disabled || input.readOnly) return stop();
    if (typeof password !== 'string') {
      const stored = await ctx.persist.get(KEY);
      if (done) return;
      if (!onSetup()) {
        if (Date.now() > deadline) stop();
        return;
      }
      if (typeof stored !== 'string' || !stored) {
        if (Date.now() > deadline) stop();
        return;
      }
      password = stored;
    }
    const current = passwordInput();
    if (!current) return;
    if (current.value || current.disabled || current.readOnly) return stop();
    // Keep the DOM value change native so React's state follows it, but never
    // submit: the administrator decides when to verify the password.
    stop();
    setReactValue(current, password);
  } catch { stop(); } finally { busy = false; }
}

const observer = new MutationObserver(update);
const timer = setInterval(update, 300);
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
void update();
