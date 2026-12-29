import { escapeHtml } from './gallery.mjs';

/** Hosted context belongs to the gateway, never to immutable slide bytes. */
export function renderViewer({ deck, isPublic = false, authenticated = false, visit = '', returnTo = '', site = {} }) {
  const destination = ['/', '/collection'].includes(returnTo) ? returnTo : authenticated ? '/collection' : '/';
  const label = destination === '/collection' ? 'Back to collection' : 'Back to public decks';
  const title = escapeHtml(deck.title || 'Untitled deck');
  const source = escapeHtml(`${deck.html}deck.html`);
  const all = deck.slide_count > 1 ? `all ${deck.slide_count} slides` : 'the slide';
  return `<!doctype html>
<html lang="en" data-visit="${escapeHtml(visit)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title} · ${escapeHtml(site.title || 'Decks')}</title>
  <link rel="stylesheet" href="/ui/viewer.css">
  <script type="module" src="/ui/viewer-client.mjs"></script>
</head>
<body class="viewer">
  <main class="viewer-content">
    <iframe data-deck-frame data-deck-src="${source}" data-return-to="${destination}" data-return-label="${label}" data-pdf="${escapeHtml(deck.pdf)}" title="${title}" allow="fullscreen"${isPublic ? ' data-public' : ''}></iframe>
    <noscript>
      <h1>${title}</h1>
      <p>The slides need JavaScript, and it is switched off here.</p>
      <p><a href="${escapeHtml(deck.pdf)}">Open the PDF</a></p>${deck.pptx ? `
      <p><a href="${escapeHtml(deck.pptx)}">Download the PowerPoint file</a></p>` : ''}
      <p><a href="${destination}">${label}</a></p>
    </noscript>
  </main>
  <p class="print-note">This page doesn’t print. Cancel, then choose the printer button in the slide controls: it opens a PDF with ${all}, one to a page.</p>
</body>
</html>`;
}
