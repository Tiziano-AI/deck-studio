/** Audience HTML only. The gateway supplies the already-authorized deck list. */
const icons = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon: '<path d="M20 14a8 8 0 0 1-10-10 8.5 8.5 0 1 0 10 10Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  editorial: '<rect x="3" y="3" width="18" height="8" rx="1"/><rect x="3" y="15" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M6 18 18 6M6 6h12v12"/>',
  download: '<path d="M12 4v11m-5-4.5 5 5 5-5M5 20h14"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

// Presentation resources are same-origin. The server still owns authorization.
function resourcePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/decks/')) return null;
  if (/[\s\\\u0000-\u001f\u007f?#]/.test(value)) return null;
  try {
    const decoded = decodeURIComponent(value);
    if (/[\\\u0000-\u001f\u007f?#]/.test(decoded)) return null;
    if (decoded.split('/').some(segment => segment === '.' || segment === '..')) return null;
    const url = new URL(value, 'https://decks.invalid');
    return url.origin === 'https://decks.invalid' && url.pathname.startsWith('/decks/') ? value : null;
  } catch {
    return null;
  }
}

function returnPath(value) {
  return value === '/' || value === '/collection' ? value : resourcePath(value) ?? '';
}

/** `visit`: the one this page was made for, so that it notices another, if that is known. `answer`: whether it answers a form. */
function shell({ site = {}, authenticated = false, visit, answer = false, page, title, body }) {
  const name = typeof site.title === 'string' && site.title.trim() ? site.title.trim() : 'Decks';
  const branded = site.brand === 'smoothoperator';
  const titleText = `${title} · ${name}`;
  const navigation = authenticated
    ? `<a class="nav-link${page === 'public' ? ' current' : ''}" href="/"${page === 'public' ? ' aria-current="page"' : ''}>Public decks</a><a class="nav-link${page === 'collection' ? ' current' : ''}" href="/collection"${page === 'collection' ? ' aria-current="page"' : ''}>Your collection</a>`
    : '';
  const access = page === 'login' ? '' : authenticated
    ? '<a class="nav-link" href="/login">Change key</a>'
    : '<a class="access-link" href="/login">Enter access key</a>';
  const logout = authenticated
    ? `<form action="/logout" method="post" class="logout" data-signed-in><button class="nav-link" type="submit">Sign out</button></form>`
    : '';
  return `<!doctype html>
<html lang="en" data-brand="${branded ? 'smoothoperator' : 'neutral'}"${visit === undefined ? '' : ` data-visit="${escapeHtml(visit)}"`}${answer ? ' data-answer' : ''}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark light">
  <title>${escapeHtml(titleText)}</title>
  <link rel="stylesheet" href="/ui/gallery.css">
  <script type="module" src="/ui/gallery-client.mjs"></script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="header">
    <a class="identity" href="/" aria-label="${escapeHtml(name)} home"><span class="word">${escapeHtml(name.toLowerCase())}<span class="brand-dot" aria-hidden="true">.</span></span>${branded ? '<span class="by">BY SMOOTHOPERATOR</span>' : ''}</a>
    <div class="head-actions">
      ${navigation ? `<nav aria-label="Collections" class="collection-nav" data-signed-in>${navigation}</nav>` : ''}
      <div class="access-actions">${access}${logout}</div>
      <div class="theme" role="group" aria-label="Color theme" data-enhance hidden>
        <button class="icon-button" type="button" aria-label="Light theme" aria-pressed="false" data-theme-choice="light">${icon('sun')}</button>
        <button class="icon-button" type="button" aria-label="Dark theme" aria-pressed="false" data-theme-choice="dark">${icon('moon')}</button>
      </div>
    </div>
  </header>
  <main id="main">${body}</main>
  <footer class="foot"><span>${escapeHtml(branded ? 'SMOOTHOPERATOR · DECKS' : name)}</span></footer>
</body>
</html>`;
}

function deckCard(deck, index, keyed) {
  const resource = resourcePath(deck.html);
  const html = resource && !keyed ? `${resource}?return_to=%2F` : resource;
  const pdf = resourcePath(deck.pdf);
  const pptx = resourcePath(deck.pptx);
  const cover = resourcePath(deck.cover);
  const title = escapeHtml(deck.title || 'Untitled deck');
  const slides = Number.isSafeInteger(deck.slide_count) && deck.slide_count > 0
    ? `${deck.slide_count} ${deck.slide_count === 1 ? 'slide' : 'slides'}` : '';
  const image = cover
    ? `<img src="${escapeHtml(cover)}" alt="" width="1600" height="900" decoding="async"${index > 1 ? ' loading="lazy"' : ''}>`
    : `<span class="cover-fallback" aria-hidden="true"><span class="cover-lines"></span><span class="cover-title">${title}</span></span>`;
  const openLabel = `Open ${deck.title || 'Untitled deck'}`;
  const visual = html
    ? `<a class="cover" href="${escapeHtml(html)}" aria-label="${escapeHtml(openLabel)}">${image}<span class="open-arrow">${icon('arrow')}</span></a>`
    : `<div class="cover">${image}</div>`;
  const downloads = [
    pdf ? `<a href="${escapeHtml(pdf)}" aria-label="${escapeHtml(`PDF: ${deck.title || 'Untitled deck'}`)}">PDF ${icon('arrow')}</a>` : '',
    pptx ? `<a href="${escapeHtml(pptx)}" aria-label="${escapeHtml(`PowerPoint: ${deck.title || 'Untitled deck'}`)}">PPTX ${icon('download')}</a>` : '',
  ].filter(Boolean).join('');
  return `<li class="deck"><article>${visual}<div><div class="deck-meta">${slides ? `<span>${slides}</span>` : '<span></span>'}<span class="deck-downloads">${downloads}</span></div><h2>${html ? `<a href="${escapeHtml(html)}">${title}</a>` : title}</h2></div></article></li>`;
}

/** Names the collection, so that whoever holds two keys sees which one is in use. */
function homeLink(className, { authenticated, label }, attributes = '') {
  return authenticated ? `<a class="${className}" href="/collection"${attributes}>Open ${escapeHtml(label || 'your collection')} <span aria-hidden="true">→</span></a>`
    : `<a class="${className}" href="/"${attributes}>Back to the public gallery <span aria-hidden="true">→</span></a>`;
}

/** A page for whoever followed a link that can't be shown. */
export function renderProblem({ title, text, ...reader }) {
  const body = `<section class="empty-state message"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${homeLink('text-link', reader)}</section>`;
  return shell({ ...reader, page: 'problem', title: title.replace(/\.$/, ''), body });
}

/** After the key for a file. A download leaves the page before it on screen, and that was the key form. */
export function renderFile({ href, ...reader }) {
  const pdf = href.endsWith('.pdf');
  const title = pdf ? 'Your PDF is ready' : 'Your PowerPoint file is ready';
  const body = `<section class="empty-state message"><h1>${title}.</h1><p>${pdf ? 'Your browser opens it or saves it with your downloads. If neither happens, use the button.' : 'Look for it in your downloads. If it isn’t there, use the button.'}</p><div class="empty-actions"><a class="button primary" href="${escapeHtml(href)}" data-start>${pdf ? 'Open the PDF' : 'Download the file'} ${icon(pdf ? 'arrow' : 'download')}</a>${homeLink('text-link', reader)}</div></section>`;
  return shell({ ...reader, page: 'file', title, body });
}

export function renderGallery({ decks = [], collection = null, authenticated = false, label = '', visit, site = {}, unavailable = false, signedOut = false } = {}) {
  const keyed = collection !== null;
  const name = typeof collection === 'string' ? collection.trim() : '';
  const title = keyed ? name || 'Your collection' : 'Public decks';
  const heading = keyed && name ? name : `${title}.`;
  const selected = Array.isArray(decks) ? decks : [];
  const layoutControls = selected.length > 2
    ? `<div class="layouts" role="group" aria-label="Gallery layout" data-enhance hidden><button class="icon-button" type="button" aria-label="Editorial layout" aria-pressed="false" data-layout="editorial">${icon('editorial')}</button><button class="icon-button" type="button" aria-label="Uniform grid" aria-pressed="true" data-layout="grid">${icon('grid')}</button></div>`
    : '';
  const empty = unavailable
    ? '<h2>Decks temporarily unavailable.</h2><p>Try again later or contact the person who shared them.</p>'
    : keyed
    ? '<h2>No decks in this collection.</h2><p>You can try another key or browse the public gallery.</p><div class="empty-actions"><a class="button primary" href="/login">Change key</a><a class="text-link" href="/">Public decks <span aria-hidden="true">→</span></a></div>'
    : `<h2>No public decks yet.</h2>${authenticated ? homeLink('text-link', { authenticated, label })
      : '<a class="text-link" href="/login">Enter an access key <span aria-hidden="true">→</span></a>'}`;
  const body = `<section class="gallery" aria-labelledby="gallery-title">
    ${signedOut ? '<p class="notice" role="status">You’re signed out, and this browser no longer opens your collection. On a shared device, also close every tab of this site and any open PDF, and delete the files you downloaded.</p>' : ''}
    <div class="gallery-top"><h1 id="gallery-title">${escapeHtml(heading)}</h1><span class="count">${String(selected.length).padStart(2, '0')} ${selected.length === 1 ? 'DECK' : 'DECKS'}</span></div>
    <div class="tools"><span class="collection"><span class="dot" aria-hidden="true"></span>${keyed ? 'Private collection' : 'Open to everyone'}</span>${layoutControls}</div>
    ${selected.length ? `<ul class="cards" data-deck-gallery>${selected.map((deck, index) => deckCard(deck, index, keyed)).join('')}</ul>` : `<div class="empty-state">${empty}</div>`}
  </section>`;
  return shell({ site, authenticated, visit, page: keyed ? 'collection' : 'public', title, body });
}

/** `refused`: the visitor's own key works, but not for this deck. For a visitor who is signed in, the page also holds the
    words it needs once the session has run out: loading it again then would lose what is being typed. */
export function renderLogin({ authenticated = false, label = '', visit, answer, site = {}, error = '', refused = false, returnTo = '' } = {}) {
  const hasTarget = Boolean(resourcePath(returnTo));
  const now = (signedIn, signedOut) => !authenticated ? signedOut : signedIn === signedOut ? signedIn
    : `<span data-signed-in>${signedIn}</span><span data-signed-out hidden>${signedOut}</span>`;
  const title = hasTarget ? 'Open this deck.' : authenticated ? 'Change your key.' : 'Your collection.';
  const current = label || 'your collection';
  const replaces = 'replaces the old one in every tab and closes any presentation it doesn’t open. A PDF that is already open stays open.';
  const note = escapeHtml(refused ? `The key you used opens ${current}, but not this deck. Enter the key that came with it. It ${replaces}`
    : authenticated ? `You’re in ${current}. A new key ${replaces}` : '');
  const hint = hasTarget ? 'The person who shared this deck has the key.' : '';
  const body = `<section class="login" aria-labelledby="login-title">
    <div class="entry">
      <h1 id="login-title">${now(title, hasTarget ? title : 'Your collection.')}</h1>
      ${hint ? `<p class="key-note" id="key-note">${now(note, hint)}</p>` : note && `<p class="key-note" id="key-note" data-signed-in>${note}</p>`}
      <form action="/login" method="post" class="key-form">
        <input type="hidden" name="return_to" value="${escapeHtml(returnPath(returnTo))}">
        <label class="key-label" for="access-key">Your access key</label>
        <div class="keybox"><input id="access-key" name="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="256" aria-describedby="key-error key-note"${error ? ' aria-invalid="true" autofocus' : ''}><button class="reveal icon-button" type="button" aria-label="Show key" aria-controls="access-key" aria-pressed="false" data-reveal-key data-enhance hidden>${icon('eye')}</button></div>
        ${error ? `<p class="error" id="key-error" role="alert">${escapeHtml(error)}</p>` : ''}
        <button class="button primary" type="submit">${now(hasTarget ? 'Change key and open deck' : 'Use this key', hasTarget ? 'Open deck' : 'Open your collection')} ${icon('arrow')}</button>
      </form>
      ${authenticated ? homeLink('public-link', { authenticated, label }, ' data-signed-in') : ''}${homeLink('public-link', {}, authenticated ? ' data-signed-out hidden' : '')}
    </div>
    <div class="art" aria-hidden="true"><div class="stack"><div class="sheet one"></div><div class="sheet two"></div><div class="sheet three"><span class="abstract">decks<span>.</span></span><span class="rule"></span></div></div></div>
  </section>`;
  // A screen reader starts with the title.
  return shell({ site, authenticated, visit, answer, page: 'login', title: `${error ? 'Error: ' : ''}${title.slice(0, -1)}`, body });
}
