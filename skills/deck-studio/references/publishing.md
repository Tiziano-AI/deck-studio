# Publish to a Decks library

Use this when somebody asks to publish or replace a deck, change who can see it,
or check that they can. Three things are separate, and permission for one is not
permission for the next:

1. a **release**: the finished files, stored for good in a library;
2. the **selection**: which release of a deck the gallery shows;
3. the **audience**: public, or people holding a viewing key.

## Before you start

You need the library's folder, the gallery's exact address, and permission from
the person for that library and that audience. No library or account comes with
this package. Commands run from a source checkout of
[Deck Studio](https://github.com/Tiziano-AI/deck-studio), found through the
project's own configuration rather than by searching upward from this skill. It
must be a Git checkout, because each release records its commit. Setting up or
updating a gallery is in the
[hosting guide](https://github.com/Tiziano-AI/deck-studio/blob/main/docs/HOSTED_DEPLOYMENT.md).

Publish only decks from people you trust: a deck's scripts run on the gallery's
own address.

## Store a release

The deck's folder holds `deck.html`, `deck.pdf`, `deck.pptx` and the `proof/`
folder from [checking and export](check-and-export.md), all from the current
files. Packaging refuses a deck that wasn't reviewed, or that changed since;
repair that at the deck, never by editing the proof.

Describe one or more decks in a JSON list:

```json
[{
  "source_dir": "/absolute/path/to/the/deck",
  "deck_id": "north-quay",
  "audience": "City council",
  "desired_action": "Approve the culvert works",
  "expected_slides": 11
}]
```

`title` and `release_id` are optional; without them the page's title and an id
made from the contents are used.

```bash
python3 scripts/package_deck_release.py --spec /absolute/spec.json \
  --library-root /absolute/library
```

The whole list is read before the first deck is stored; each deck's proof is
checked in its turn. Each planned release is printed before it is stored and its
outcome after, and the final JSON lists what was completed, also when a later
deck fails. Repeating the same command is safe:
an identical release answers `already_present`. A stored release never changes;
changed files get a new id. Storing shows the deck to nobody.

If the library is on another computer, package into a local one, then
[transfer and promote](https://github.com/Tiziano-AI/deck-studio/blob/main/docs/HOSTED_DEPLOYMENT.md#add-a-release-from-another-computer)
the release folder there.

## Select it and choose who sees it

These commands talk to the running gallery at the address in `DECKS_URL`.
Supply the management token through `DECKS_MANAGEMENT_TOKEN` or `--token-stdin`
from wherever it is kept safe, never as an argument, in an address or in a log.
`--help` lists everything.

```bash
CLI=publisher/static-server/src/cli.mjs
node "$CLI" decks access north-quay               # who can see it; not_found if never shown
node "$CLI" decks publish north-quay --release RELEASE_ID
node "$CLI" keys issue --label "City council"     # shows the key once
node "$CLI" decks grant north-quay --key KEY_ID
node "$CLI" decks public north-quay --value true  # only if public was authorized
```

- **A new deck starts private,** with no key.
- **A new release of a deck keeps its audience,** public or not. Look at
  `decks access` before you replace one.
- A key opens a collection of the decks granted to it, titled with the key's
  label. `--scope all` lets its holder view every selected deck, and manage
  nothing.
- **A key can be forwarded.** It opens the door for whoever holds it and proves
  nothing about who they are. Hand it over only through the channel the person
  authorized; the tool never sends it.
- `keys revoke` and `decks revoke` also end access in pages already open. They
  can't recall a downloaded copy.

`releases list` shows what the library holds. It lists damaged neighbors as
`issues` without hiding the rest; `complete: false` means part of the library
couldn't be read.

## Share the link

Share `/decks/<deck_id>/<release_id>/` on the gallery's address, with the slash.
The slides fill the window, and the gallery adds a button that leads back to the
collection, or to the public page. `#slide-7` at the end opens slide 7. The PDF
and the PowerPoint download from the gallery, for the same people.

Then look at it as the audience will: in a private window, with the key if there
is one. The deck opens, moves and downloads. Without a key, a private deck's
address asks for one, and so does the direct address of its PDF. A successful
command isn't proof that anybody can see the deck.

## When something goes wrong

| You see | Do |
| --- | --- |
| Packaging says proof is stale or missing | Render, look, record and export again from the current files. |
| `release_not_admitted` | The gallery refused the release you selected, and shows the same one as before. `python3 <skill>/scripts/release_admission.py` with the release's folder, where the library is, names the reason. |
| `delivery_profile_mismatch` | The deck was checked with another version of Deck Studio than the gallery runs. Check and export it again with a matching one, look, and store a new release. |
| `immutable_conflict` | That release id already holds other files. Use a new id. |
| `missing_deliverable` | A new selection needs all three formats. Decks already selected without a PowerPoint keep working. |
| A lost connection, or `outcome_unknown`, after publishing or changing access | Look first (`decks access`, `keys list`), then decide. Nothing is repeated for you. |
| The same after issuing a key | **Don't issue again.** Find the new key with `keys list`, then rotate or revoke it. |
| The same after rotating a key | The old key may already be dead. Find it with `keys list` and rotate it again. |

Leave alone what you don't recognize in a library, including its lock file and
unfinished uploads: report it to whoever runs it.
