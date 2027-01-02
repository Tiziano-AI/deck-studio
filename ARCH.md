# How Deck Studio is built, and why

Deck Studio helps an agent say something worth understanding, deciding or doing,
in a form an audience can use. Everything here serves two results: a checked deck
on somebody's computer, and, only if they want it, that deck in a gallery they
host. The first never depends on the second.

## Parts

| Part | Owns |
| --- | --- |
| `skills/deck-studio/` | The skill, its guides, the slide runtime, the styles and every tool that makes or checks a deck. Installed whole, it works without this repository. |
| `scripts/` | What only the repository needs: packaging a release, checking the source, tests |
| `publisher/static-server/` | The gallery: pages, viewer, access policy, management API and its command line |

Inside the skill's `scripts/`, a few files are the single owner of something
others depend on:

- `browser_contract.mjs` and `browser_runtime.mjs`: which browser, and the only
  way it is started;
- `capture_runtime.mjs`: how a deck is opened, settled and photographed, for the
  check and the PDF alike;
- `delivery_profile.mjs`: which files a deck may use and which network and script
  rules it runs under, for the check and the gallery alike;
- `export_pptx.mjs` with `pptx/`: the editable PowerPoint, measured from the deck
  as the browser draws it. In there, `compare.mjs` and `redraw.js` draw the
  finished file again and hold it beside the deck. They share no code with the
  converter, or they would repeat its mistakes and agree with them. Only their
  drawing shows what a chart stands on, so its words get their color from there;
- `release_admission.py`: whether a deck may be stored or shown;
- `release_store.py`: the only way into a library.

`styles/` holds finished decks to study, each with a guide to its look. No tool
reads them, so one can be added or dropped without touching code.

## One composition

An agent composes a deck once, as a fixed 1920×1080 HTML page. The PDF is
photographed from it and the PowerPoint is converted from it, so the three can't
drift apart, and a correction is made in one place. What the deck means lives
outside it, in the outline or brief it was made from, so a visual repair can be
checked against something other than itself.

The page is checked under the gallery's own rules: no network, known file types,
nothing outside its folder. A deck that passes on a computer therefore works
offline, next year, and in the gallery, without being made again.

## The browser

The package brings its own copy of one exact Chrome for Testing version, starts
only that, and always with its sandbox. Whatever browser a person has would
change line breaks and pictures from one computer to the next. Setup verifies the
version's official metadata before downloading. Nothing downloads while a deck is
being made.

## Proof is tied to bytes

The check, the review, the PDF and the PowerPoint each record the SHA-256 of the
files they saw. Change a file and its proof no longer counts. This lets a gallery
trust a check that ran on another computer, and it stops an old "looks good" from
following a changed deck.

A tool can record that slides were rendered, never that they are good. That is
the review's job, written by whoever looked. Its record names the files before
anybody looks. It appears complete, and after that only the reviewer writes to
it. So a file swapped meanwhile is noticed whatever its date, and no tool of ours
writes over a verdict.

The reports also carry the SHA-256 of `delivery_profile.mjs`. **Changing one byte
of that file, even a comment, means no stored release can be selected again until
it is checked anew,** going back to an earlier release included. Decks already
shown aren't affected. Leave the file out of tidying.

## A release and its audience are different things

A **release** is a complete, checked folder at `decks/<deck>/<release>/` in a
library, with a manifest listing every file and its digest. It is staged beside
its destination, admitted, then renamed into place under a lock, so it exists
whole or not at all. It never changes afterwards. The id comes from the contents
unless somebody names it.

The **policy** is a SQLite file outside the library. It says which release of a
deck is shown, whether it is public, and which keys may open it. Storing a
release grants nothing, and nothing in the library can grant access. If the
policy is missing or damaged the gallery refuses to start, because a guess could
show a private deck to everybody.

New selections need HTML, PDF and PowerPoint with their proof. Releases stored
before that rule, without a PowerPoint, are still served if they are selected.
They can't be selected afresh, and nobody rewrites them.

`release_admission.py` uses only Python's standard library and four files beside
it: `proof_identity.py`, `validate_deck.py`, `pptx_inspection.py` and
`delivery_profile.mjs`. Packaging, promotion and the gallery all run it, so there
is one answer to "may this be shown". The gallery runs it as a separate process
without secrets, with limits on time and output, and checks the bytes again just
before it changes the selection. If it fails, the selection and its audience stay
as they were.

## Who can read what

| Who | Can read |
| --- | --- |
| Anybody | Public decks |
| A key's holder | The decks granted to that key |
| An owner's key (`--scope all`) | Every selected deck |
| The management token | Everything, through `/api/v1` and the command line |

- Every file of a deck is authorized on its own request, so a revoked key or a
  removed deck stops working in pages already open.
- Visitors reach only the selected release. Earlier releases, manifests and proof
  are for management.
- A viewing key can't manage, and the management token can't be used as a key.
- A key is shown once, when it is made. After an unclear result, find it in the
  list and rotate or revoke it; issuing another could leave a live key nobody
  knows about.
- A key is a secret, not an identity: whoever holds it gets in.

**The people who publish are trusted.** A deck's HTML and scripts run on the
gallery's own address. This is a gallery for your own decks, not a place for
strangers to upload.

The page at `/decks/<deck>/<release>/` is the gallery's viewer around the deck's
unchanged `deck.html`. The way back to the collection is added there, so it can
improve without touching a stored deck.

## What a passing check proves

| Passing | Shows | Doesn't show |
| --- | --- | --- |
| Source checks and tests | The tools do what their tests say | That an installed copy or a gallery does |
| Render check | Nothing mechanical is broken | That the slides are clear or good |
| Review | Somebody looked and accepted these exact slides | That the claims in them are true |
| Admission | The files are complete and are the reviewed ones | That the right people can see them |
