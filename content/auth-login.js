// /login is a BrowserRouter route. Its React controls can mount after the inject.
function onLogin() {
  return ctx.safe_uid && window.isSecureContext && location.host === ctx.request.host &&
    location.pathname === '/login' && window.self === window.top;
}
if (!onLogin()) return;

function nativeControls() {
  const logo = document.querySelector(
    '#root img[alt="Octop"][src="/logo_horizontal_dark.png"], #root img[alt="Octop"][src="/logo_horizontal_white.png"]'
  );
  const card = logo?.parentElement;
  if (!card?.querySelector('[data-testid="login-forgot-password-toggle"]')) return;
  const username = card.querySelector('input.octop-input[type="text"]');
  const password = card.querySelector('input.octop-input[type="password"]');
  const submit = card.querySelector('button.octop-btn-primary');
  if (username && password && submit) return { username, password, submit };
}

function setReactValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

let controls;
let saved;
function stop() {
  observer.disconnect();
  clearTimeout(timeout);
}

async function update() {
  try {
    if (!onLogin()) return stop();
    const fields = nativeControls();
    if (!controls) {
      if (!fields) return;
      if (fields.submit.dataset.lzcOctopAttempt || fields.username.value || fields.password.value) return stop();
      fields.submit.dataset.lzcOctopAttempt = '1';
      controls = fields;
      const credential = await ctx.persist.get('octop.login.v1');
      // Navigation, a native rerender or user input may have won the storage read.
      if (!onLogin() || nativeControls()?.submit !== controls.submit ||
          controls.username.value || controls.password.value ||
          !credential?.username || !credential.password) return stop();
      setReactValue(controls.username, credential.username);
      setReactValue(controls.password, credential.password);
      saved = credential;
    }
    if (!saved) return;
    if (nativeControls()?.submit !== controls.submit || controls.username.value !== saved.username ||
        controls.password.value !== saved.password) return stop();
    // Clicking the native button retains Octop's CAPTCHA, error handling, JWT
    // storage and redirect. Never retry a rejection or override typed credentials.
    if (!controls.submit.disabled) {
      stop();
      controls.submit.click();
    }
  } catch { stop(); }
}

const observer = new MutationObserver(update);
const timeout = setTimeout(stop, 120000);
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
void update();
