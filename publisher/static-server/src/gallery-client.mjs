import { announce, onSessionChange } from './session.mjs';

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
  wait(form);
  document.querySelector('[role="alert"]')?.remove();
  let status;
  let answer;
  try {
    const response = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(new FormData(form)), signal: AbortSignal.timeout(15000) });
    status = response.status;
    answer = await response.json();
  } catch { /* No answer, or none of this server's. */ }
  if (answer?.ok) {
    // The other windows close what they show even if the way on is lost from here.
    announce();
    const next = new URL(answer.data.location, location.href);
    if (form === keyForm) {
      next.hash = location.hash; // The key opens the slide this address names now.
      showKey(false);
      key.value = '';
    }
    if (next.href === location.href) location.reload();
    else location.assign(next);
    return;
  }
  wait(null);
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  if (form === keyForm) {
    message.className = 'error';
    message.id = 'key-error';
    const refusal = [401, 429].includes(status) ? answer?.error.message : undefined;
    message.textContent = refusal ?? 'This site isn’t answering. Look at your connection and try again.';
    form.querySelector('.keybox').after(message);
    key.setAttribute('aria-describedby', message.id);
    const wrong = Boolean(refusal) && status === 401;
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
  document.getElementById('main').focus();
});

const reveal = document.querySelector('[data-reveal-key]');
function showKey(show) {
  key.type = show ? 'text' : 'password';
  reveal.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
  reveal.setAttribute('aria-pressed', String(show));
}
if (key) {
  reveal.addEventListener('click', () => showKey(key.type === 'password'));
  // A restored browser page must not bring back a key, least of all a readable one.
  window.addEventListener('pageshow', event => {
    if (event.persisted) key.value = '';
    showKey(false);
  });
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
  // At /login itself this page may be the answer to a key, and reloading it would send that key again.
  if (location.pathname === '/login' && !location.search) {
    location.replace(`/login?return_to=${encodeURIComponent(keyForm?.elements.return_to.value ?? '')}${location.hash}`);
  } else location.reload();
}
onSessionChange(() => {
  if (asking || key?.value) return false; // This page is about to leave, or someone is typing and the form still works.
  showSession();
});
