// Registration forms generate the account secret so the user only reviews it.
// The setup wizard's admin step and the invite page both have a form with an
// email field and new-password inputs; other setup steps and the model/API-key
// forms do not, which keeps this from touching unrelated secrets.
if (!ctx.safe_uid || !window.isSecureContext || location.host !== ctx.request.host ||
    window.self !== window.top) return;

const GUARD = '__lzcOctopAccountFill';
if (window[GUARD]) return;
window[GUARD] = true;

function onRegistrationPage() {
  return location.pathname === '/setup' || location.pathname === '/invite';
}

function registrationForm() {
  const root = document.getElementById('root');
  if (!root) return null;
  for (const form of root.querySelectorAll('form')) {
    if (!form.querySelector('input[type="email"]')) continue;
    const passwords = [...form.querySelectorAll('input[autocomplete="new-password"][type="password"]')];
    if (!passwords.length) continue;
    const username = [...form.querySelectorAll('input')].find(input =>
      input.type !== 'password' && input.type !== 'email' && input.type !== 'hidden' &&
      !input.disabled && !input.readOnly);
    return { username: username || null, passwords };
  }
  return null;
}

function setReactValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function generatePassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let password = letters[bytes[0] % letters.length] + digits[bytes[1] % digits.length];
  for (let i = 2; i < bytes.length; i++) password += all[bytes[i] % all.length];
  return password;
}

function suggestedUsername() {
  const base = String(ctx.safe_uid || '').replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 64);
  if (base) return base;
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return 'user-' + [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

let done = false;
let busy = false;
let username;
let password;
const deadline = Date.now() + 600000;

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
    if (!onRegistrationPage()) {
      if (Date.now() > deadline) stop();
      return;
    }
    const form = registrationForm();
    if (!form) {
      if (Date.now() > deadline) stop();
      return;
    }
    if (form.username && !form.username.value) {
      if (!username) username = suggestedUsername();
      setReactValue(form.username, username);
    }
    // Respect a password the user already typed; otherwise fill every empty
    // new-password field (password and confirmation) with one generated value.
    if (!form.passwords.some(input => input.value)) {
      if (!password) password = generatePassword();
      for (const input of form.passwords) {
        if (!input.value) setReactValue(input, password);
      }
    }
    const filled = form.passwords.every(input => input.value) &&
      (!form.username || form.username.value);
    if (filled) stop();
  } catch { stop(); } finally { busy = false; }
}

const observer = new MutationObserver(update);
const timer = setInterval(update, 300);
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
void update();
