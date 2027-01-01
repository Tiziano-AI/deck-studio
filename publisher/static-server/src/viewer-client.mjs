import { onSessionChange, signedOut, visit } from './session.mjs';

const frame = document.querySelector('[data-deck-frame]');
const slideHash = value => /^#slide-[1-9]\d*$/.test(value) ? value : '';

function presentationWindow() {
  try {
    const child = frame?.contentWindow;
    return child?.WebSlidesStudio ? child : null;
  } catch {
    // A denied or cross-origin destination is not an active presentation.
    return null;
  }
}

function integrateControls(child) {
  const controls = child.document.querySelector('.deck-controls');
  const reset = controls?.querySelector('[data-action="reset"]');
  if (!controls || !reset) return;

  // Selected releases keep their accepted bytes. Enhance their existing pill
  // in the live DOM instead of creating another navigation surface or runtime.
  reset.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.7 8.4M3 4v6h6"/></svg>';
  reset.title = 'Reset to first slide (R)';
  reset.setAttribute('aria-keyshortcuts', 'R');

  const button = (href, target, label, path) => {
    const link = child.document.createElement('a');
    link.className = 'deck-button';
    link.setAttribute('href', href);
    link.target = target;
    link.title = label;
    link.setAttribute('aria-label', label);
    link.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
    controls.append(link);
    return link;
  };
  button(frame.dataset.pdf, '_blank', 'Print or save the PDF', 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z').rel = 'noopener';
  const link = button(frame.dataset.returnTo, '_top', frame.dataset.returnLabel, 'm3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9');
  link.dataset.viewerReturn = '';

  // Existing releases predate icon links. Keep the shared pill's geometry,
  // focus reveal and touch access without changing its auto-hide mechanism.
  const style = child.document.createElement('style');
  style.textContent = '.deck-controls .deck-button{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;text-decoration:none;vertical-align:middle}.deck-controls svg{flex:none}.deck-controls{bottom:calc(22px + env(safe-area-inset-bottom));flex-wrap:wrap;justify-content:center;width:max-content;max-width:calc(100vw - 16px);border-radius:26px}@media(pointer:coarse){.deck-controls .deck-button{min-width:44px;height:44px}}';
  child.document.head.append(style);
}

function followLink(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  // Attributes, because the properties of a link inside an SVG are not text.
  const link = event.target?.closest?.('a');
  const href = link?.getAttribute('href') ?? link?.getAttribute('xlink:href');
  if (href == null || link.hasAttribute('download') || !['', '_self'].includes((link.getAttribute('target') || '').toLowerCase())) return;
  const child = presentationWindow();
  if (!child) return;
  let target;
  // For a mistyped address a browser would put an empty page in the place of the slides.
  try { target = new URL(href, child.document.baseURI); } catch { event.preventDefault(); return; }
  // Keep in-deck fragments (including slide links) inside the presentation.
  if (target.origin === child.location.origin && target.pathname === child.location.pathname && target.search === child.location.search && target.hash) {
    if (!slideHash(target.hash)) return;
    event.preventDefault();
    if (target.hash !== child.location.hash) {
      child.history.pushState(null, '', target.hash);
      child.dispatchEvent(new child.HashChangeEvent('hashchange'));
    }
    return;
  }
  if (!['http:', 'https:'].includes(target.protocol)) return;
  // Evidence and calls to action retain ordinary top-level browser navigation;
  // the frame is for slides, not for browsing their linked destinations.
  event.preventDefault();
  location.assign(target.href);
}

const slideUrl = hash => `${location.pathname}${location.search}${hash}`;

// Share/reload the visible viewer URL without changing the presentation runtime
// or adding another history entry for the same slide transition.
function reflectSlide() {
  const hash = slideHash(presentationWindow()?.location.hash ?? '');
  if (hash && location.hash !== hash) history.replaceState(null, '', slideUrl(hash));
}

// A step the deck adds to the history goes to this page instead. Browsers lose
// or misplace a frame's own steps once a visitor leaves the page and comes back.
function keepHistoryHere(child) {
  const replace = child.history.replaceState.bind(child.history);
  child.history.pushState = (state, title, url) => {
    replace(state, title, url);
    const hash = slideHash(child.location.hash);
    if (hash && location.hash !== hash) history.pushState(null, '', slideUrl(hash));
  };
}

function restoreSlide() {
  const child = presentationWindow();
  const hash = slideHash(location.hash);
  if (!hash || !child || child.location.hash === hash) return;
  child.history.replaceState(null, '', `${child.location.pathname}${child.location.search}${hash}`);
  child.dispatchEvent(new child.HashChangeEvent('hashchange'));
}

if (frame) {
  frame.addEventListener('load', () => {
    const child = presentationWindow();
    // Expired/revoked access may load a login or denial instead of a deck.
    if (!child) return;
    keepHistoryHere(child);
    restoreSlide();
    integrateControls(child);
    child.document.addEventListener('webslides:slidechange', reflectSlide);
    child.addEventListener('hashchange', reflectSlide);
    child.document.addEventListener('click', followLink);
    reflectSlide();
    if (document.activeElement === document.body || document.activeElement === frame) {
      child.focus();
      child.document.querySelector('.deck-stage')?.focus({ preventScroll: true });
    }
  });
  const source = new URL(frame.dataset.deckSrc, location.href);
  source.hash = location.hash; // A slide, or something on one: the presentation knows where it is.
  frame.src = source.href;
  window.addEventListener('hashchange', restoreSlide);
  window.addEventListener('popstate', restoreSlide);
  // This page holds nothing but the slides, and they take the keys. Not at once: the browser is still moving the focus here.
  window.addEventListener('focus', () => setTimeout(() => presentationWindow()?.focus()));
}

// Signing out closes a private deck in every tab, and so does a new key that doesn't open it.
// An expired session, or a server that can't be reached, leaves a talk alone. So does either change in a public deck.
const isPublic = frame?.hasAttribute('data-public');
onSessionChange(async now => {
  if (!now) return;
  if (signedOut(now) && !isPublic) { location.reload(); return; }
  const { status } = await fetch(location.pathname, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15000) }).catch(() => ({}));
  if (status === 200 || visit() !== now) return; // A later change asks for itself.
  // 404: a newer release has taken this one's place, so nobody can say whether the key would open it.
  if ([401, 403].includes(status) || (status === 404 && !isPublic)) { location.reload(); return; }
  return false;
});
