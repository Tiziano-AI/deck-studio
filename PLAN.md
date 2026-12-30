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

## A key page left open overnight

Somebody signs out, leaves a gallery page open for more than 12 hours and comes
back to it. The page then loads itself again although nothing changed. On a slow
connection that empties a key pasted in the meantime, and offline Chrome shows its
own error page. Let a page that was made after a sign-out stay when that cookie
expires (`showSession` in `gallery-client.mjs`). It touches the sign-in, so
somebody who didn't write it reads it before it goes online.

## The gallery's base

The gallery runs on Node 26 only.

- **The database class.** Node 26.11 renamed `DatabaseSync` to `Database` and
  keeps the old name without a warning. Node 24 knows only the old name, and
  some tests import the gallery on Node 24. Rename when they no longer do.
- **The operating system.** The image uses Debian 12, whose long-term support
  ends on 30 June 2028, before Node 26's does. Move to a newer Debian, with its
  newer Python, before then, and test it as a change of its own.

## Waiting for others

- **Playwright** 1.66.1 carries a package with a published, low-severity advisory
  that Deck Studio doesn't reach ([how to check](AGENTS.md#refresh-what-is-pinned)). Take the
  next stable release that carries hono 4.13.26 or later.
