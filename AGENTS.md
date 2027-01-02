# Working on Deck Studio

Start with [README.md](README.md) for what it is and [ARCH.md](ARCH.md) for how it
fits together. [PLAN.md](PLAN.md) holds only work still owed: remove an item when
it ships or is dropped.

## Boundaries

- A deck is delivered as HTML, PDF and editable PowerPoint, from one source of
  meaning and one HTML page. A passing tool never establishes that a deck looks
  good; somebody has to look.
- Write the skill in `skills/deck-studio/SKILL.md` and `references/`, never in an
  installed copy. Each rule lives in one guide. `SKILL.md` stays within 8,000
  bytes: when a message names the skill, Codex gives the model no more than that.
- Steps 1–5 of the skill, and the paragraphs of `composition.md` on figures,
  sparse slides and lettering, won blind comparisons in this wording. Change them
  only with a new comparison. Adding conditions about what a deck should say was
  tried twice and crowded the slides. A final check for things the audience hasn't
  been given was tried once: readers met fewer gaps, but the decks weren't better.
  So was telling agents to hold title, frame, scale and crop still between slides
  of one layout: titles jumped less, but both judges found two of six decks more
  monotonous than the old ones, and never the other way round.
  So was adding, for an example the person only likes, "not its layout or its
  colors; the rest comes from their subject": both judges found less in the new
  deck of what had been liked. That an agent first says what it thinks was liked,
  and keeps it, is the maintainer's rule and stays. And 32 px instead of 24 for
  somebody who reads alone got none of four votes.
- The tools start only the package's own browser, through `browser_runtime.mjs`,
  with its sandbox on. Don't add another route or a way around a refusal.
- `delivery_profile.mjs` is part of every stored proof, byte for byte
  ([why](ARCH.md#proof-is-tied-to-bytes)). Change it only when the rules it holds
  must change, and tell gallery owners what it costs them.
- Making decks and running a gallery are separate. Publishing a deck, granting
  access, using a credential and deploying each need their own permission.
- This repository is public. Keep out private paths, incidents, approvals,
  captures, libraries and secrets, and describe the product, not one person's
  computers.

## Change it

English for source, documents and commits. Biome, not ESLint, for JavaScript.
Work in the saved checkout on its current branch and keep other people's changes.
Check the links and tables in any Markdown you touch; the source check resolves
the links inside the skill, not their `#anchors`.

After every change:

```bash
python3 scripts/validate_product.py
git diff --check
```

Then the tests of what you changed. Those marked * need a prepared package
(`setup_runtime.mjs --install`), named in
`DECKS_TEST_SKILL_ROOT=/absolute/prepared/deck-studio`.

| Changed | Run |
| --- | --- |
| Source checks, deck validation | `python3 -m unittest scripts/test_validate_product.py scripts/test_validate_deck.py` |
| Packaging, library, admission | `python3 -m unittest scripts/test_release_admission.py scripts/test_packaging_atomic.py scripts/test_proof_identity.py` * |
| Setup | `node --test scripts/test_setup_runtime.mjs` |
| Slide runtime, check, PDF | `node --test scripts/test_runtime.mjs` * |
| PowerPoint | `DECKS_TEST_NATIVE_PPTX=1 DECKS_TEST_NATIVE_RENDER=1 python3 -m unittest scripts/test_pptx_producer.py`, `node --test scripts/test_pptx_compare.mjs` * |
| Gallery (Node 26 only) | `npm test --prefix publisher/static-server` |
| What the check and the gallery share | `node --test scripts/test_delivery_profile.mjs scripts/test_delivery_gateway.mjs scripts/test_viewer_gateway.mjs` * |

Run every suite together on Linux, also when you work on a Mac: a virtual machine
or container on the same computer will do. On macOS each start of the full Chrome
leaves Mach ports in WindowServer that only a logout frees, and a complete run
starts it again and again. On the Mac itself, run only the tests of what you changed.

For a new or changed style, look at every slide in Safari or Chrome. Include
Linux in the review. A Chrome review on Linux covers both requirements. Its deck
states no viewing distance, so that nobody copies one, and the check finds no
text in it too small for somebody who reads alone. Sizes in its guide are for that
reader; how large text must be stands only in `composition.md`.

A style's words and sizes stand only in its `deck.html`, where an agent changes
them. A script in `source/` may draw a picture that has to be calculated; it never
writes the page. The source check refuses one that does.

Changing a guide changes what agents do. Before a release that rewrites one, have
the same requests made with the old and the new text and compared by somebody who
doesn't know which is which.

## Refresh what is pinned

At every release:

- **Browser.** Move to Chrome for Testing's current Stable when it is newer than
  the pin; never back. Read that version's official metadata, which must still
  offer macOS and Linux on both x64 and ARM64. Change version, address and digest
  together in `browser_contract.mjs`, then render and export real decks and
  compare.
- **Node.js.** The minimum versions are security floors. Read Node's
  vulnerability posts as well as its release index, which has missed one. A new
  major version is refused until its floor has been reviewed. The floors stand in
  the two `package.json` files and the lock file, setup's `runtime_check.mjs`,
  the gallery's `node-floor.mjs` and `cli.mjs`, `plugin.json`, README and the
  install and hosting guides.
- **npm packages.** Latest stable. `npm audit` sees neither the browser nor what
  Playwright bundles inside `playwright-core`; compare the packages in its
  license files with the published advisories.

## Release

`origin` is public. One explicit approval can cover the pushes, tag, catalog pins
and installations it names; check each against the shared
[release convention](https://github.com/Tiziano-AI/plugins/blob/main/AGENTS.md#release-convention),
and don't repeat one already done. Read the whole outgoing history, not only the
final tree, and leave private recovery refs and bundles out of it.

Anything changed under `skills/` needs a new plugin version. The version stands
in `plugin.json`, `.claude-plugin/plugin.json`, the two `package.json` files and
the lock file. A pushed commit, an installed plugin, a deployed gallery and a
published deck are four different things: say which of them happened.

The shared catalog links to `docs/DISTRIBUTION.md#prepare-the-selected-package`.
Keep that file and heading, or change both repositories together.
