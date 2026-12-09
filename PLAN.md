# Deck Studio plan

Planned work only. Current behavior is owned by [README.md](README.md),
[ARCH.md](ARCH.md) and [docs/](docs/). Every item below is **not started** and
waits for the maintainer's go. A change to anything under `skills/` is a
changed plugin payload, so it ships as a new version under the shared release
convention, and each public push, tag and catalog pin needs its own approval.

**Proposed order:** the runtime step, then the small defects; the catalog
waits for its own decision.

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
bundled nor loaded, which every adaptation has to replace before its first
render; the catalog does not say so up front.

## Reinstall a missing or out-of-date runtime

**Problem:** `setup_runtime.mjs --install` puts the locked npm packages and
Chrome inside the installed package (`skills/deck-studio/node_modules`). The
host owns that directory and can replace it: a catalog refresh can reinstall
the same plugin version from source alone, and every newly installed version
starts without it. `--check` then fails, and deck production stops until
someone runs `--install` again.

**Planned step:** keep the package-local location. Give `--check` its own
result for a runtime that is missing or out of date (absent packages, or a
browser or package version other than the locked one), and have the skill
tell the agent to run `--install` on that result and only then. A refusal
with `No usable sandbox` still stops for the host administrator, as
[Linux ARM64 readiness](docs/LINUX_ARM64.md) requires, and any other launch
failure stops for diagnosis. `--install` runs `npm ci` in place, which removes
`node_modules` first, so it must also become safe when two agents start it on
a shared installation: hold an install lock, check again once it is held, and
prepare the new tree beside the old one before swapping it in. The step needs
network access and downloads again after every replacement. It replaces the
missing-runtime guidance in [Linux ARM64 readiness](docs/LINUX_ARM64.md) and
the skill's runtime section.

Production must also stop writing into the installed package. The Python
checks import sibling modules, so an ordinary validation or PowerPoint
inspection leaves `scripts/__pycache__` there. A host that compares the
installed package with its source then sees a changed package and may replace
it, prepared runtime included.

## Windows producer

No release has run on Windows, and the docs say so. From a reading of the
source, not a run: `setup_runtime.mjs` starts `npm` by name without a shell,
which Windows cannot resolve to `npm.cmd`; `browser_runtime.mjs` requires a
version line on stdout that the GUI `chrome.exe` does not print; the entry
checks in `setup_runtime.mjs` and `build_pptx.mjs` compare `realpathSync`
results, which leave 8.3 short names and drive-letter case unresolved; and
`build_pptx.mjs` defaults to a `python3` command. The symlinked-skill test in
`scripts/test_pptx_producer.py` needs symlink privilege and the same Python
choice. Qualifying Windows means fixing these and running the Development
gates there; until a user needs it, the docs' statement stands.

## Gateway runtime upkeep

The gateway runs on the Node 26 line only. Three follow-ups are owed:

- *Refuse a Node below the floor at startup.* Only the image build checks
  `>=26.15.0 <27`. Give `server.mjs` and the access CLI one shared check in
  their direct-start blocks, tested, and have the Dockerfile call it. The
  gateway's own tests then need that Node, so say so beside the Development
  gates.
- *SQLite class name.* Node 26.11 renamed `DatabaseSync` to `Database` and
  keeps the old name as a documented, warning-free alias. Node 24 has only the
  old name, and the producer's delivery and viewer tests import the gateway on
  that line, so the rename waits until those tests stop running on Node 24.
- *Base system.* The image stays on Debian 12 (`bookworm-slim`), whose long
  term support ends on 30 June 2028, before Node 26 does. Move to the Node 26
  image's default Debian release, with its newer Python, as a qualified image
  change before then.

## Small defects

- *Density count.* `render_qa.mjs` adds the full `textContent` of every
  visible element on a slide, so text inside nested elements is counted once
  for each ancestor. The reported word and character counts, and the density
  warnings they trigger, are inflated.
- *PDF proof path.* The `--proof` argument of `export_pdf.mjs` names a report
  it writes, and it writes there before capture starts. Passing an existing
  report, such as the render QA `proof/report.json`, overwrites it.
- *Missing PowerPoint file.* `pptx_inspection.py` reports a path that does not
  exist as "PPTX must be a local file no larger than 100 MiB". The file is
  gateway admission source, so a clearer message ships with a gateway rebuild.
- *Gateway entry checks.* `publisher/static-server/src/cli.mjs` and
  `server.mjs` decide whether they were started directly by comparing
  unresolved paths, so starting either through a symlinked path does nothing.
  The container starts them by real path; a fix changes the gateway image.
- *Setup's npm.* `setup_runtime.mjs --install` runs the first `npm` on `PATH`,
  which need not belong to the Node.js that setup just admitted.
- *False overlap warnings.* `render_qa.mjs` reports an overlap between inline
  spans of one wrapped sentence, and between line boxes that only share
  line-height padding.
- *No intentional bleed.* `render_qa.mjs` fails any element past the stage
  (`slide_bounds_overflow`) with no way to declare a deliberate full-bleed
  drawing, and the composition guidance does not say bleed is unsupported.
- *PowerPoint frame width.* `render_pptx.py` writes 1921×1080 frames for a
  16:9 deck, and its report and frames with owner-only permissions.
- *PowerPoint language.* `build_pptx.mjs` sets US English on every run, so a
  deck in another language needs per-run tags the guide does not mention.
- *PDF title.* `export_pdf.mjs` leaves the PDF's Title metadata empty.
- *Local acceptance record.* The native PowerPoint guide lets a local-only
  inspection live in a README, while visual acceptance requires
  `proof/visual-review.json` for the HTML of the same local deck. Decide one
  rule for local delivery.
- *Inline SVG ids.* The runtime guide does not warn that ids inside inline SVG
  are document-wide, so a marker defined on one slide and used on another
  disappears while its slide is hidden.
- *Register guidance.* `DECKS.md` holds the peer and explanatory registers
  late in a long file, and its claim-headline principle does not point to the
  peer register's plain-label exception.
