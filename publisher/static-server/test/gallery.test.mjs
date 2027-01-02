import assert from 'node:assert/strict';
import test from 'node:test';
import { renderFile, renderGallery, renderLogin, renderProblem } from '../src/gallery.mjs';

const deck = {
  deck_id: 'sample', title: 'Sample deck', slide_count: 7,
  html: '/decks/sample/release/', pdf: '/decks/sample/release/deck.pdf',
  cover: '/decks/sample/release/assets/cover.jpg',
};

test('the public entrance links to the actual deck, PDF and cover', () => {
  const page = renderGallery({ decks: [deck], visit: '' });
  assert.match(page, /<html lang="en" data-brand="neutral" data-visit="">/);
  assert.match(page, /<h1 id="gallery-title">Public decks\.<\/h1>/);
  assert.match(page, /href="\/decks\/sample\/release\/\?return_to=%2F"/);
  assert.match(page, /href="\/decks\/sample\/release\/deck.pdf"/);
  assert.match(page, /src="\/decks\/sample\/release\/assets\/cover.jpg"/);
  assert.match(page, /7 slides/);
  assert.match(page, /href="\/login">Enter access key/);
  assert.doesNotMatch(page, /dialog|demo|preview|SMOOTHOPERATOR/);
  assert.doesNotMatch(page, />PPTX|PowerPoint:/);
});

test('only available native companions expose a PowerPoint download', () => {
  const page = renderGallery({ decks: [{ ...deck, pptx: '/decks/sample/release/deck.pptx' }] });
  assert.match(page, /href="\/decks\/sample\/release\/deck.pptx" aria-label="PowerPoint: Sample deck"/, "without access the link must open the key page, not save it");
  assert.match(page, />PPTX /);
  assert.match(page, /href="\/decks\/sample\/release\/deck.pdf"/);
});

test('public browsing and the keyed collection remain distinct navigation', () => {
  const publicPage = renderGallery({ decks: [deck], authenticated: true });
  assert.match(publicPage, /Public decks\.<\/h1>/);
  assert.match(publicPage, /href="\/collection">Your collection/);
  assert.match(publicPage, /action="\/logout" method="post"/);
  const collection = renderGallery({ decks: [deck], collection: 'Research', authenticated: true });
  assert.match(collection, /<h1 id="gallery-title">Research<\/h1>/);
  assert.match(collection, /<title>Research · Decks<\/title>/);
  assert.match(collection, />Private collection<\/span>/);
  assert.match(collection, /href="\/collection" aria-current="page"/);
  assert.match(collection, /href="\/decks\/sample\/release\/"/);
  assert.doesNotMatch(collection, /return_to=/);
});

test('text and attribute values are escaped without rendering backstage metadata', () => {
  const page = renderGallery({
    decks: [{ ...deck, title: '<img src=x onerror="alert(1)">', proof: 'hidden-proof', source: { secret: 'hidden-secret' } }],
    collection: '<script>bad()</script>', site: { title: 'A & B' },
    authenticated: true,
  });
  assert.doesNotMatch(page, /<script>bad|<img src=x|<svg\/onload|hidden-proof|hidden-secret/);
  assert.match(page, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(page, /<h1 id="gallery-title">&lt;script&gt;bad\(\)&lt;\/script&gt;<\/h1>/);
  assert.match(page, /<title>&lt;script&gt;bad\(\)&lt;\/script&gt; · A &amp; B<\/title>/);
});

test('collection names preserve their text and use a safe fallback when metadata is missing', () => {
  const named = renderGallery({ collection: '  Acme R&D.  ', authenticated: true });
  assert.match(named, /<h1 id="gallery-title">Acme R&amp;D\.<\/h1>/);
  assert.match(named, /<title>Acme R&amp;D\. · Decks<\/title>/);
  for (const collection of ['', '   ', 42]) {
    const page = renderGallery({ collection, authenticated: true });
    assert.match(page, /<h1 id="gallery-title">Your collection\.<\/h1>/);
    assert.match(page, /<title>Your collection · Decks<\/title>/);
    assert.match(page, /Private collection<\/span>/);
  }
});

test('nonlocal and traversal presentation URLs never become active links', () => {
  for (const path of ['https://evil.invalid/a', '//evil.invalid/a', 'javascript:alert(1)', '/decks/a/../private', '/decks/a/%2e%2e/private', '/decks/a%5cb', '/decks/a?secret=yes', '/decks/a#x', '/decks/%00', '/decks/%zz']) {
    const page = renderGallery({ decks: [{ ...deck, html: path, pdf: path, pptx: path, cover: path }] });
    assert.doesNotMatch(page, /<a class="cover"|<img src=|aria-label="PDF:|aria-label="PowerPoint:/, path);
    assert.match(page, /class="cover-fallback"/, path);
  }
});

test('login posts the key and hidden return target with associated field errors', () => {
  const page = renderLogin({ returnTo: '/decks/private/release/deck.html', error: 'Key not recognised.' });
  assert.match(page, /<h1 id="login-title">Open this deck\.<\/h1>/);
  assert.match(page, /action="\/login" method="post"/);
  assert.match(page, /name="return_to" value="\/decks\/private\/release\/deck.html"/);
  assert.match(page, /name="key" type="password"/);
  assert.match(page, /aria-describedby="key-error key-note" aria-invalid="true"/);
  assert.match(page, /id="key-error" role="alert">Key not recognised\./);
  assert.match(page, /<title>Error: Open this deck · Decks<\/title>/);
  assert.doesNotMatch(page, /name="key"[^>]*value=|>private<|Private deck title/);
});

test('the key page says which key is in use and why another is needed', () => {
  const label = 'Mill <Road>';
  const refused = renderLogin({ returnTo: '/decks/a/r1/', authenticated: true, label, refused: true });
  const replaces = 'replaces the old one in every tab and closes any presentation it doesn’t open\\. A PDF that is already open stays open\\.';
  assert.match(refused, new RegExp(`The key you used opens Mill &lt;Road&gt;, but not this deck\\..* It ${replaces}.*Change key and open deck`, 's'));
  assert.match(refused, /class="public-link" href="\/collection" data-signed-in>Open Mill &lt;Road&gt; </);
  assert.match(renderLogin({ authenticated: true, label }), new RegExp(`You’re in Mill &lt;Road&gt;\\. A new key ${replaces}.*Use this key`, 's'));
  assert.match(renderLogin({ returnTo: '/decks/a/r1/' }), /The person who shared this deck has the key\./);
});

test('a page that can\'t be shown says so in words and leads back', () => {
  const page = renderProblem({ title: 'There\'s <nothing> here.', text: 'A & B', site: { title: 'Library' } });
  assert.match(page, /<h1>There&#39;s &lt;nothing&gt; here\.<\/h1><p>A &amp; B<\/p><a class="text-link" href="\/">/);
  assert.match(page, /<title>There&#39;s &lt;nothing&gt; here · Library<\/title>/);
});

test('after its key, a file gets a page with a link to it and a way on', () => {
  const powerpoint = renderFile({ href: '/decks/a/r1/deck.pptx', authenticated: true });
  assert.match(powerpoint, /<h1>Your PowerPoint file is ready\.<\/h1>.*href="\/decks\/a\/r1\/deck\.pptx" data-start>Download the file.*href="\/collection">Open your collection/s);
  assert.doesNotMatch(powerpoint, /access-key/);
  assert.match(renderFile({ href: '/decks/a/r1/deck.pdf', authenticated: true }), /<h1>Your PDF is ready\.<\/h1>.*data-start>Open the PDF/s);
});

test('the UI does not echo invalid redirects or brand HTML', () => {
  const page = renderLogin({ returnTo: 'https://evil.invalid', site: { title: '<script>x</script>', brand: '<img>' } });
  assert.match(page, /name="return_to" value=""/);
  assert.match(page, /data-brand="neutral"/);
  assert.doesNotMatch(page, /evil.invalid|<script>x/);
  const branded = renderGallery({ site: { brand: 'smoothoperator' } });
  assert.match(branded, /data-brand="smoothoperator"/);
  assert.match(branded, /BY SMOOTHOPERATOR/);
});

test('empty states and enhancement controls preserve useful non-JavaScript HTML', () => {
  const empty = renderGallery();
  assert.match(empty, /No public decks yet\./);
  assert.match(empty, /<a class="text-link" href="\/login">Enter an access key/);
  const signedIn = renderGallery({ authenticated: true, label: 'Empty collection' });
  assert.match(signedIn, /No public decks yet\.<\/h2><a class="text-link" href="\/collection">Open Empty collection /);
  assert.match(renderGallery({ signedOut: true }), /role="status">You’re signed out, /);
  const collection = renderGallery({ collection: 'Empty collection', authenticated: true });
  assert.match(collection, /No decks in this collection\./);
  assert.match(collection, /href="\/login">Change key/);
  assert.match(collection, /href="\/">Public decks/);
  assert.doesNotMatch(empty, /data-layout=/);
  const multiple = renderGallery({ decks: [deck, deck, deck] });
  assert.match(multiple, /aria-label="Gallery layout" data-enhance hidden/);
  assert.match(multiple, /<ul class="cards" data-deck-gallery>/);
  assert.match(multiple, /class="skip-link" href="#main"/);
  assert.match(multiple, /loading="lazy"/);
});
