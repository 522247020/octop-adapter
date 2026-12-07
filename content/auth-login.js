// The app shell at "/" reaches /login with a client-side navigate when there
// is no token, so this inject lives on the shell too and waits for the route.
if (!ctx.safe_uid || !window.isSecureContext || location.host !== ctx.request.host ||
    window.self !== window.top) return;

const GUARD = '__lzcOctopLoginFill';
if (window[GUARD]) return;
window[GUARD] = true;

function onLogin() {
  return location.pathname === '/login';
}

// The Octop 1.0.2 login card renders its inputs without name/type, so locate
// the two native fields by role inside the card identified by the logo.
function nativeControls() {
  const logo = document.querySelector(
    '#root img[alt="Octop"][src="/logo_horizontal_dark.png"], #root img[alt="Octop"][src="/logo_horizontal_white.png"]'
  );
  const card = logo?.parentElement;
  if (!card?.querySelector('[data-testid="login-forgot-password-toggle"]')) return;
  // 1.0.2 renders the username input without type/name, so match the two
  // native fields by their DOM role rather than attributes that are absent.
  const username = card.querySelector(
    'input:not([type="password"]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="range"]):not([type="submit"])'
  );
  const password = card.querySelector('input[type="password"]');
  if (username && password) return { username, password };
}

function setReactValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

let done = false;
let busy = false;
let credential;
const deadline = Date.now() + 60000;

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
    if (!onLogin()) {
      if (Date.now() > deadline) stop();
      return;
    }
    const fields = nativeControls();
    if (!fields) {
      if (Date.now() > deadline) stop();
      return;
    }
    // Never overwrite what the user or the browser's password manager filled.
    if (fields.username.value || fields.password.value) return stop();
    if (!credential) {
      const stored = await ctx.persist.get('octop.login.v1');
      if (done) return;
      if (!onLogin()) {
        if (Date.now() > deadline) stop();
        return;
      }
      if (!stored?.username || typeof stored.password !== 'string' || !stored.password) return stop();
      credential = stored;
    }
    const current = nativeControls();
    if (!current) return stop();
    if (current.username.value || current.password.value) return stop();
    // Fill only: the user completes the CAPTCHA and clicks the sign-in button.
    stop();
    setReactValue(current.username, credential.username);
    setReactValue(current.password, credential.password);
  } catch { stop(); } finally { busy = false; }
}

const observer = new MutationObserver(update);
const timer = setInterval(update, 300);
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
void update();
