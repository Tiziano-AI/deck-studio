import { announce, onSessionChange, signedOut, visit } from './session.mjs';

// Only display preferences live here. Access keys and sessions belong to the server.
const root = document.documentElement;
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* Preferences are optional. */ } },
};
const media = window.matchMedia('(prefers-color-scheme: light)');
let theme = storage.get('decks.theme');
if (!['light', 'dark'].includes(theme)) theme = null;

function setTheme(value, remember = false) {
  root.dataset.theme = value;
  for (const button of document.querySelectorAll('[data-theme-choice]')) {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === value));
  }
  if (remember) {
    theme = value;
    storage.set('decks.theme', value);
  }
}

setTheme(theme ?? (media.matches ? 'light' : 'dark'));
for (const button of document.querySelectorAll('[data-theme-choice]')) {
  button.addEventListener('click', () => setTheme(button.dataset.themeChoice, true));
}
media.addEventListener('change', event => {
  if (theme === null) setTheme(event.matches ? 'light' : 'dark');
});

const gallery = document.querySelector('[data-deck-gallery]');
const layoutButtons = document.querySelectorAll('button[data-layout]');
function setLayout(value) {
  if (!gallery) return;
  gallery.dataset.layout = value;
  for (const button of layoutButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.layout === value));
  }
}
setLayout(storage.get('decks.layout') === 'editorial' ? 'editorial' : 'grid');
for (const button of layoutButtons) {
  button.addEventListener('click', () => {
    setLayout(button.dataset.layout);
    storage.set('decks.layout', button.dataset.layout);
  });
}

// This page sends its forms itself and leaves once the server has answered. A browser whose request is lost shows a page
// of its own, or nothing at all, and nobody learns whether this device is still signed in.
const key = document.getElementById('access-key');
const keyForm = key?.form;
let asking = null;
function wait(form) {
  (form ?? asking)?.toggleAttribute('data-asking', Boolean(form));
  asking = form;
}
async function submit(event) {
  event.preventDefault();
  if (asking) return;
  const form = event.currentTarget;
  const body = new URLSearchParams(new FormData(form));
  const before = visit();
  wait(form);
  document.querySelector('[role="alert"]')?.remove();
  if (key) key.ariaInvalid = null;
  const answer = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(15000) })
    .then(async response => ({ ...await response.json(), status: response.status })).catch(() => ({}));
  // Anything on the way can answer, and an answer can break off. What the server did shows in its cookie.
  const now = visit();
  const { location: path } = (answer.status === 200 && answer.ok === true && answer.data) || {};
  const next = typeof path === 'string' && path.startsWith('/') && new URL(location.origin + path);
  if (form === keyForm ? now && now !== before && !signedOut(now) : signedOut(now)) {
    // The other windows close what they show even if the way on is lost from here.
    announce();
    if (key) forgetKey();
    if (!next) { showSession(); return; }
    if (form === keyForm) next.hash = location.hash; // The key opens the slide this address names now.
    // The next page takes this one's place: nobody needs to come back to a form that has done its work. A browser doesn't
    // load an address it already shows if a slide is named, and after a reload Safari can magnify the key page like the deck.
    if (next.href === location.href) history.replaceState(null, '', `${location.pathname}${location.search || '?'}&${location.hash}`);
    location.replace(next);
    return;
  }
  wait(null);
  lookAgain();
  const { code, message: reason } = (form === keyForm && answer.ok === false && answer.error) || {};
  const refusal = code && { 401: 'key_refused', 429: 'busy' }[answer.status] === code && typeof reason === 'string' && reason.trim();
  const wrong = refusal && answer.status === 401;
  if (wrong && key.value !== body.get('key')) return; // Another key stands there by now, and nobody has checked that one.
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  if (form === keyForm) {
    message.className = 'error';
    message.id = 'key-error';
    message.textContent = refusal || (next
      ? 'Your browser didn’t keep this site’s cookie, so your key can’t open anything. Allow cookies here and try again.'
      : 'This site isn’t answering. Look at your connection and try again.');
    form.querySelector('.keybox').after(message);
    key.ariaInvalid = wrong ? 'true' : null;
    if (wrong) {
      key.value = '';
      key.focus();
    }
  } else {
    message.className = 'notice';
    message.textContent = 'This site isn’t answering, so you may still be signed in. Don’t hand back this device yet. Look at your connection and sign out again.';
    (document.querySelector('.entry') ?? document.querySelector('main > section')).prepend(message);
  }
  message.scrollIntoView({ block: 'nearest' });
}
for (const form of document.querySelectorAll('form')) form.addEventListener('submit', submit);
window.addEventListener('pageshow', event => { if (event.persisted) wait(null); });

// Skipping to the content mustn't change the address: on a key page it names the slide to open.
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  // It takes the focus for this once. If it always did, a tap on a card would leave the focus on all of the content, and
  // Safari goes back to what has the focus: the top, not the card.
  const main = document.getElementById('main');
  main.tabIndex = -1;
  main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  main.focus();
});

const reveal = document.querySelector('[data-reveal-key]');
function showKey(show) {
  key.type = show ? 'text' : 'password';
  reveal.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
  reveal.setAttribute('aria-pressed', String(show));
}
function forgetKey() {
  key.value = '';
  showKey(false);
}
if (key) {
  reveal.addEventListener('click', () => showKey(key.type === 'password'));
  // A page that someone comes back to must not bring back a key, least of all a readable one.
  window.addEventListener('pagehide', forgetKey);
  // Nor may one stay that was typed before this script came, if somebody signed in or out meanwhile.
  if (visit() && (root.dataset.visit ?? visit()) !== visit()) forgetKey();
}
for (const control of document.querySelectorAll('[data-enhance]')) control.hidden = false;

// The file asked for before the key. Coming back to this page must not fetch it again.
const file = document.querySelector('[data-start]');
if (file && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
  // Any sooner, and Safari drops the rest of this page to fetch the file.
  window.addEventListener('load', () => location.replace(file.href));
}

/** Load this page again as whoever is signed in now. */
function showSession() {
  if (key) forgetKey(); // Now: if the connection is gone too, Safari may leave this page standing.
  // To load the answer to a form again is to send the form again.
  // At a file's address, reloading would fetch the file and leave this page as it is.
  if ('answer' in root.dataset || keyForm && /\.\w+$/.test(location.pathname)) {
    location.replace(`/login?return_to=${encodeURIComponent(keyForm?.elements.return_to.value ?? '')}${location.hash}`);
  } else location.reload();
}
/** Change the key page's words where they stand: what is typed while a page loads again is lost. */
function sayItRanOut() {
  const heading = document.getElementById('login-title');
  const title = () => heading.innerText.trim().slice(0, -1);
  const before = title();
  for (const words of document.querySelectorAll('[data-signed-in]')) words.remove();
  for (const words of document.querySelectorAll('[data-signed-out]')) words.hidden = false;
  document.title = document.title.replace(before, title());
}
const lookAgain = onSessionChange(now => {
  // A key typed here goes at once. Nobody may find it after a sign-out, and after a sign-in the page has to say first
  // that another key closes what is open.
  if (now && key) forgetKey();
  if (asking) return false; // This page may be about to leave.
  // A session that ran out is nobody's doing: it takes no message somebody has yet to read and no key they are typing.
  // One about a key stays beside the new words. One about a lost sign-out needs the page as it is.
  if (!now && document.querySelector(key ? '.notice[role="alert"]' : '[role="alert"]')) return false;
  if (!now && key) sayItRanOut(); else showSession();
});
