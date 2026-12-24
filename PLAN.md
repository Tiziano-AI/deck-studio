# Deck Studio plan

Planned work only. Current behavior is owned by [README.md](README.md),
[ARCH.md](ARCH.md) and [docs/](docs/). Every item below is **not started** and
waits for the maintainer's go. For publication and installation, check
[what the approval covers](AGENTS.md#changes-and-validation).

**Proposed order:** what a deck says, then gateway runtime upkeep; the catalog
waits for its own decision and Windows for a user who needs it. The upstream
watches act when their release appears.

## Catalog after the visual-direction change

The skill now takes a deck's look from its subject and opens the catalog only
afterwards, as an accelerator; the catalog itself still holds all 56 systems.
What that change did not touch (checked at `4c34601`): 29 of 56 systems put
warm paper on most slides; most bold demos share one chrome and one content
layout (tracked-mono kicker and folio, equal numbered card rows, rows of big
numbers and plain bar charts); the eight house starters are one skeleton in
eight palettes; the 12 safe presets are short seeds with no render; and the
catalog table still leads with tone.

Any change to the catalog's size is the maintainer's separate decision. Settle
clusters first, then render one hard comparison slide for one representative
per cluster (about 15–18), not all 56, and bring the proposal with those
renders. Proposed: fold the eight house starters into two or three systems
developed from unlike worlds; retire near-duplicates only after rendering one
of Deck Studio's own recipes per cluster; stop leading with the count. A count
change is a release that touches `README.md`, `ARCH.md`, `plugin.json`,
`docs/DISTRIBUTION.md`, the template-index tests,
`skills/deck-studio/templates/index.json` and both catalog descriptions.

**Unknown:** how closely the upstream demo decks match the edited recipes (no
render of a bold recipe exists yet). Recipes also name fonts that are neither
bundled nor loaded; the catalog tells an adaptation to acquire or localize
them, so each one does that or replaces them before its first render.

## What a deck says, and where

In blind comparisons the new visual guidance mainly improved how decks look.
Where a judge still preferred the other deck, the reason was mostly what it said
and in what order: every decision asked for on the first page, both sides of a
disagreement argued with their costs, a place to record each decision, a price
beside its margin. Judges also found conditions lost where a slide squeezed a
qualified fact into a short line. Decide whether
[communication.md](skills/deck-studio/references/communication.md) should say
more about either, and test the change the same way before shipping it.

## Windows producer

No release has run on Windows, and the docs say so. From a reading of the
source, not a run: `setup_runtime.mjs` looks for npm's JavaScript entry only
where Unix installations place it, takes its install lock by renaming one
directory onto another, which Windows refuses, and stops its install children
through POSIX process groups; it and `browser_runtime.mjs` require a version
line on stdout that the GUI `chrome.exe` does not print; the entry checks in
`setup_runtime.mjs` and `build_pptx.mjs` compare `realpathSync` results, which
leave 8.3 short names and drive-letter case unresolved; and `build_pptx.mjs`
defaults to a `python3` command. The symlinked-skill test in
`scripts/test_pptx_producer.py` needs symlink privilege and the same Python
choice. Qualifying Windows means fixing these and running the Development
gates there; until a user needs it, the docs' statement stands.

## Gateway runtime upkeep

The gateway runs on the Node 26 line only. Two follow-ups are owed:

- *SQLite class name.* Node 26.11 renamed `DatabaseSync` to `Database` and
  keeps the old name as a documented, warning-free alias. Node 24 has only the
  old name, and the producer's delivery and viewer tests import the gateway on
  that line, so the rename waits until those tests stop running on Node 24.
- *Base system.* The image stays on Debian 12 (`bookworm-slim`), whose long
  term support ends on 30 June 2028, before Node 26 does. Move to the Node 26
  image's default Debian release, with its newer Python, as a qualified image
  change before then.

## Upstream watches

- *Playwright's bundled packages.* The locked Playwright 1.66.1 bundles one
  package that a published advisory covers, a low-severity one that Deck Studio
  does not reach ([distribution](docs/DISTRIBUTION.md) gives the check). Take the
  next stable release that bundles hono 4.13.26 or later.
- *PptxGenJS `image-size` override.* The scoped npm override stays until
  PptxGenJS updates its own dependency declaration; reassess it then.
- *PptxGenJS output repairs.* `build_pptx.mjs` removes the paragraph settings
  that PptxGenJS 4.0.1 repeats and corrects its `folderCorner`. The producer
  test fails once upstream stops repeating them; drop the repairs then.
- *PowerPoint speaker-note language.* PptxGenJS tags speaker notes as US
  English whatever the deck's calls name. The native PowerPoint guide states
  the limit; drop that sentence when upstream lets an author set it.
