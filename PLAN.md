# Deck Studio plan

Planned work only. Current behavior is owned by [README.md](README.md),
[ARCH.md](ARCH.md) and [docs/](docs/). Every item below is **not started** and
waits for the maintainer's go. A change to anything under `skills/` is a
changed plugin payload, so it ships as a new version under the shared release
convention, and each public push, tag and catalog pin needs its own approval.

**Proposed order:** the browser and dependency refresh as a small release of
its own, then visual direction together with the runtime step.

## Browser and dependency refresh

**Why:** the [browser contract](skills/deck-studio/scripts/browser_contract.mjs)
pins Chrome for Testing 156.0.8078.47. Stable was 158.0.8127.107 on
4 December 2026, and Chrome's releases in between carry security fixes,
including one for which Google says an exploit exists in the wild
(CVE-2026-125350, fixed in 157.0.8103.50). Chrome for Testing publishes no
156 build with that fix (its last is 156.0.8078.80), so the fix means a newer
major version. The sandbox stays on, but the pinned browser does meet outside
content: an ordinary local render loads the remote images and fonts a deck
links, and an existing deck someone supplies is opened as it is.

Playwright 1.64.1 also bundles cross-spawn 7.0.6, which
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
covers (command injection on Windows when spawning batch files). A lockfile
audit cannot see bundled code; Playwright 1.65.2 bundles the fixed 7.1.0.

**Change:** move the pin to current Stable by the procedure in
[distribution](docs/DISTRIBUTION.md#requirements), and state there that every
later release does the same. Update the direct dependencies to latest stable,
and review the producer's and the gateway's Node security floors against each
supported line's latest security release at that time (24.22.3 and 26.13.1 in
November 2026; Node has announced the next for on or shortly after
9 December 2026).

**Acceptance:** the README's Development gates, then one rendered deck checked
by eye in HTML, PDF and native PowerPoint on the prepared runtime.

**Hosts:** the refresh puts Chrome at a new executable path, because the
browser directory is named by its version, and native hosts also install each
plugin version in its own directory. A host whose sandbox allowance is
attached to either path needs its administrator's decision again
([Linux ARM64 readiness](docs/LINUX_ARM64.md)).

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
