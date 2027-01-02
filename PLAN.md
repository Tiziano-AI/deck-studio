# Deck Studio plan

Only work that is still owed. How things are now stands in [README.md](README.md),
[ARCH.md](ARCH.md) and [docs/](docs/). Nothing below has been started, and each
item waits for the maintainer's go. Remove an item when it ships or is dropped.

## Windows

Neither making decks on Windows nor opening the PowerPoint there has been tried.
They are two separate questions, and both wait until somebody needs them.

- **Opening the PowerPoint** is parked by the maintainer (30 December 2026). When
  it is wanted: open converted decks in PowerPoint for Windows and look at the
  embedded typefaces, the shadows and the pictures beside the browser. If something
  differs, repair the converter or name it in
  [the PowerPoint guide](skills/deck-studio/references/powerpoint.md).
- **Making decks** can wait for somebody who needs it. From reading the source,
  not from a run: setup looks for npm where Unix keeps it and stops its children
  as a Unix process group; it reads the browser's version from standard output,
  which Chrome for Windows doesn't print; and the check calls Python as
  `python3`. Repair these, then run every test in [AGENTS.md](AGENTS.md) there.

## Reviews and links

Found with made-up decks; no real deck is known to have met any of these.

- **A review should hold to what was seen.** Until a review is bound, a change is
  noticed only by a file's date. An older file moved over a reviewed attachment
  still counts as reviewed, and an unchanged one with a newer date doesn't. Keep
  the identity of each file when it is inspected, and compare that.
- **A rejection can get lost.** One saved while binding takes its last look at the
  evidence is overwritten with the approval. Look at the draft last, or keep it
  beside the bound review.
- **A link with an empty part,** like `files//app.html`, passes every check, and the
  gallery then doesn't find the page. The check should refuse it.

## The gallery's base

The gallery runs on Node 26 only.

- **The key page.** When a session has run out, the page loads itself again as soon
  as somebody returns to it. What is typed while it loads is lost. Change its words
  in place instead.
- **The database class.** Node 26.11 renamed `DatabaseSync` to `Database` and
  keeps the old name without a warning. Node 24 knows only the old name, and
  some tests import the gallery on Node 24. Rename when they no longer do.
- **The operating system.** The image uses Debian 12, whose long-term support
  ends on 30 June 2028, before Node 26's does. Move to a newer Debian, with its
  newer Python, before then, and test it as a change of its own.

## Waiting for others

- **Playwright** 1.66.1, the latest stable, carries packages with published
  advisories: hono, minimatch and, with four of high severity, ws
  ([how to check](AGENTS.md#refresh-what-is-pinned)). Deck Studio's tools talk only to the browser
  they start themselves. Take the next stable release that carries repaired ones.
