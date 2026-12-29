import { onSessionChange } from './session.mjs';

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

// A link to one slide still opens it after the key: a browser carries the form's fragment through the redirect.
const keyForm = document.querySelector('.key-form');
if (keyForm && /^#slide-[1-9]\d*$/.test(location.hash)) keyForm.action = `/login${location.hash}`;

const reveal = document.querySelector('[data-reveal-key]');
const key = document.getElementById('access-key');
if (reveal && key) {
  reveal.addEventListener('click', () => {
    const show = key.type === 'password';
    key.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-label', show ? 'Hide key' : 'Show key');
    reveal.setAttribute('aria-pressed', String(show));
  });
  // A restored browser page must not bring back a key, least of all a readable one.
  window.addEventListener('pageshow', event => {
    if (event.persisted) key.value = '';
    key.type = 'password';
    reveal.setAttribute('aria-label', 'Show key');
    reveal.setAttribute('aria-pressed', 'false');
  });
}
for (const control of document.querySelectorAll('[data-enhance]')) control.hidden = false;

// The file asked for before the key. Coming back to this page must not fetch it again.
const file = document.querySelector('[data-start]');
if (file && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
  // Any sooner, and Safari drops the rest of this page to fetch the file.
  window.addEventListener('load', () => location.replace(file.href));
}

onSessionChange(() => {
  if (key?.value) return false; // Someone is typing, and this form still works.
  // At /login itself this page may be the answer to a key, and reloading it would send that key again.
  if (location.pathname === '/login' && !location.search) {
    location.replace(`/login?return_to=${encodeURIComponent(keyForm?.elements.return_to.value ?? '')}${location.hash}`);
  } else location.reload();
});
