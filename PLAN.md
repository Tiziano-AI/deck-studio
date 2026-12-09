# Deck Studio plan

Planned work only. Current behavior is owned by [README.md](README.md),
[ARCH.md](ARCH.md) and [docs/](docs/). Every item below is **not started** and
waits for the maintainer's go. A change to anything under `skills/` is a
changed plugin payload, so it ships as a new version under the shared release
convention, and each public push, tag and catalog pin needs its own approval.

**Proposed order:** visual direction together with the runtime step.

## Visual direction comes from the subject

**Aim:** a deck's look comes from its subject's own world (its occasion,
objects, vocabulary, evidence and rhythm), not from a model's first answer or
a catalog row.

**What the source does now** (checked at `4c34601`):

- *Selection order.* "Compose for the real material" in the skill asks for a
  visual register, then sends the agent to the alphabetical catalog to
  shortlist by tone and density words. Nothing asks for the subject's world.
  [Composition](skills/deck-studio/references/composition.md) offers stock
  genre names as its example of a concrete visual intent.
- *Unnamed first answers in the catalog.* 29 of 56 systems put warm paper on
  most slides. Most bold demos share one chrome and one content layout:
  tracked-mono kicker and folio, equal numbered card rows, rows of big numbers
  and plain bar charts. The eight house starters are one skeleton in eight
  palettes. The 12 safe presets are short seeds with no render.
- *Fixed PowerPoint look.* The only native example is Arial on white with navy
  and cyan, and no stated direction maps into native composition.
- *Acceptance assumes a template.* The required `template_fit` field in
  [visual acceptance](skills/deck-studio/references/visual-acceptance.md),
  enforced by `skills/deck-studio/scripts/release_admission.py`, frames review
  as fit to a selected system.

**Keep:** "Modern by itself is not a design decision", building the hardest
slide first, and adapting or building a custom system. The repair is mostly
reordering and naming, not new doctrine.

**Direction:**

1. Where selection happens, make the order explicit: the subject's world,
   then a direction stated as decisions, then a catalog system only as an
   accelerator. This touches the skill's composition section,
   [template selection](skills/deck-studio/references/template-selection.md),
   the generated catalog header in
   `skills/deck-studio/scripts/build_template_index.py` and
   `selection_contract.start` in `skills/deck-studio/templates/index.json`.
2. Replace the genre examples in composition; add a visual-direction field to
   `skills/deck-studio/assets/deck-discovery-brief.md`.
3. Name first answers briefly, each beside the case where it is right, without
   banning them. Look: cream paper with serif and tracked-mono labels; black
   stage with one beam; neobrutalist hard shadow; corporate navy, cyan and
   Arial. Composition: equal numbered cards; a row of big numbers; a plain bar
   chart; 2×2 tiles. Offer alternatives on equal footing and judge them by the
   result, because a single named alternative becomes the next default.
4. Let the stated direction drive native PowerPoint composition as well as
   HTML.
5. Keep the `template_fit` name and redefine it as the direction, what it was
   tested against, and the system it started from, if any. Admission requires
   only that the field be non-empty text and the gateway never displays it,
   so admitted library releases are unaffected as long as that check stays as
   it is.
6. Replace guidance like for like, with one owner per rule.

**Acceptance:** two briefs that are not client work, a decision deck and an
unlike one, each judged in HTML and native PowerPoint at its hardest slide by
looking at the rendered result. The pair accompanies the release proposal.

**Catalog (separate decision):** the visual-direction release keeps all 56
systems and changes only how the catalog is introduced (step 1). Settle
clusters first, then render the hard comparison slide for one representative
per cluster (about 15–18), not all 56, and bring the maintainer any proposal
with those renders. Proposed: fold the eight house starters into two or three
systems developed from unlike worlds; retire near-duplicates only after
rendering one of Deck Studio's own recipes per cluster; stop leading with the
count. A count change is a release that touches `README.md`, `ARCH.md`,
`plugin.json`, `docs/DISTRIBUTION.md`, the template-index tests,
`skills/deck-studio/templates/index.json` and both catalog descriptions.

**Unknown:** how closely the upstream demo decks match the edited recipes
(no render of a bold recipe exists yet); how agents choose a system in
ordinary use.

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
