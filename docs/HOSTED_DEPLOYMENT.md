# Host a gallery

The gallery is an optional web server for finished decks. It shows public decks
to everybody and opens a private collection to people who hold a viewing key.
This guide is for whoever runs it: build it, give it storage, put it online, keep
it safe. Making decks doesn't need it, and publishing one is in the
[publishing guide](../skills/deck-studio/references/publishing.md).
[ARCH.md](../ARCH.md) explains why it is built this way.

You need Node.js 26.x (26.15.1 or later), Python 3.9 or later, HTTPS in front of
it, and storage that survives a restart. Run one gallery process per library.

## What it stores

```text
library/
  .incoming/                 uploads on their way in, never shown
  decks/<deck>/<release>/    finished releases, never changed
policy.sqlite                which release is shown, who may see it, keys, sessions
```

The library and the policy file are separate on purpose, and the policy file
stays outside the library. Losing the first loses decks; losing the second loses
who may see them. Neither belongs in a container image or in a plugin's folder.

## Try it on this computer

From a checkout, with absolute paths of your own:

```sh
mkdir -p /absolute/gallery/library
node publisher/static-server/src/cli.mjs policy init \
  --db /absolute/gallery/policy.sqlite --library-root /absolute/gallery/library

export DECKS_LIBRARY_ROOT=/absolute/gallery/library
export DECKS_POLICY_PATH=/absolute/gallery/policy.sqlite
export DECKS_MANAGEMENT_TOKEN="$(openssl rand -hex 32)"
node publisher/static-server/src/server.mjs
```

It listens on `http://127.0.0.1:3000`. `policy init` makes an empty policy: no
deck is shown and no key exists until you say so. It never overwrites one. Don't
run it to repair a missing or damaged policy: the gallery refuses to start
without a good one because an invented policy could open or close decks nobody
decided about.

## Settings

| Variable | Value |
| --- | --- |
| `DECKS_LIBRARY_ROOT` | The library folder. The image uses `/data/library`. |
| `DECKS_POLICY_PATH` | The policy file. The image uses `/data/policy/policy.sqlite`. |
| `DECKS_MANAGEMENT_TOKEN` | A long random secret, at least 32 characters. It controls everything; no viewing key can. |
| `DECKS_ORIGIN` | The exact public address, such as `https://decks.example.com`. Required in production, and HTTPS there. |
| `NODE_ENV` | `production` online (the image sets it). |
| `HOST`, `PORT` | Where it listens: `127.0.0.1` and 3000 on a computer, `0.0.0.0` and 3000 in the image. |
| `DECKS_SITE_TITLE` | The gallery's name. Optional. |
| `DECKS_ADMISSION_PYTHON` | The Python to use, if not `python3`. Optional. |

Give secrets through your provider's secret store, not in arguments, images,
addresses or logs. The token is read at startup, so a changed one takes effect,
and the old one stops working, only when the process is replaced.

## Build the image

Build from a commit you have reviewed, unpacked into a new folder outside the
checkout. That leaves out Git history, local files and anything uncommitted.

```sh
mkdir "$EXPORT"
git archive "$COMMIT" | tar -x -C "$EXPORT"
docker build --platform linux/amd64 \
  -f "$EXPORT/publisher/static-server/Dockerfile" \
  -t decks-gateway:candidate "$EXPORT"
```

The context is the repository's root, because the server shares its checks with
the skill; the `.dockerignore` there lets in only the files the server needs. The
image holds Node, Python and the server, runs as user 1000, and has no browser,
no deck tools, no library and no secret. Keep the commit and the image's id: the
base tag moves, so building again later makes a different image to test.

## Prepare its storage

The image expects one volume at `/data`, writable by user 1000. For a new volume:

```sh
docker run --rm --user 0 --mount "type=volume,src=$VOLUME,dst=/data" \
  --entrypoint sh decks-gateway:candidate -c \
  'mkdir -p /data/library/.incoming /data/policy && chown -R 1000:1000 /data'
docker run --rm --mount "type=volume,src=$VOLUME,dst=/data" \
  decks-gateway:candidate node /app/publisher/static-server/src/cli.mjs \
  policy init --db /data/policy/policy.sqlite --library-root /data/library
```

Run the first only on a volume that is new and yours: it changes the owner of
everything inside. If the server can't write later, repair the ownership; don't
run it as root or open the file to everybody.

## On Railway

Upload the unpacked folder as the source and keep its root as the build context.

| Setting | Value |
| --- | --- |
| Root directory, source, start command, config file | Not set |
| Variable `RAILWAY_DOCKERFILE_PATH` | `publisher/static-server/Dockerfile` |
| Replicas | 1 |
| Volume | mounted at `/data` |
| Health check | `/healthz`, 120 seconds |
| Restart | on failure, 3 times |

Read these back from Railway before deploying: an uploaded file doesn't show what
the service selected. `/healthz` answers `{"ok":true}` to any host name, so the
health check needs no change to `DECKS_ORIGIN`. It says the policy can be read,
not that people can see their decks. A volume there can't be shared by two
running deployments, so a new version means a short interruption.

## Add a release from another computer

Upload the whole release folder into a new folder directly inside the library's
`.incoming/`, never into `decks/`: an upload can stop halfway. Then promote it
where the library is, with the image's own tools:

```sh
python3 /app/skills/deck-studio/scripts/release_store.py promote \
  /data/library/.incoming/NAME --library-root /data/library
```

It checks every file again, then moves the complete folder into place in one
step. `already_present` means the same release was there already; different files
under the same id are refused. Promoting shows the deck to nobody: select it with
the [publishing guide](../skills/deck-studio/references/publishing.md#select-it-and-choose-who-sees-it).

With Railway's command line, a volume path starts at the volume's root, so
`/library/.incoming/NAME` is `/data/library/.incoming/NAME` inside. After an
upload that may have failed, look at what is there before sending it again, and
leave folders you don't recognize to their owner.

## Before people use it

Test the running service, in a browser, as each kind of visitor:

- Anybody: the public page and a public deck work without a key. A private deck,
  and every file of it, doesn't.
- Two keys with different decks: each opens only its own, and neither reaches the
  other's by its address. Signing in, changing the key and signing out work.
- An open page stops working after its key is revoked or its deck is taken away.
- No visitor can open an earlier release, a manifest, the proof or anything under
  `/api/`, not even with an "all" key.
- A deck fills the window; the bar at its bottom moves, restarts and leads back;
  a link ending in `#slide-3` opens slide 3. Try a phone too.
- The PDF and PowerPoint download and match the stored files.
- After a restart, the same decks are shown to the same people. With the storage
  missing or not writable, the service refuses to start.

## Update or replace it

Look first at what people use now: address, decks, keys and storage. Then build
and test the new image, and keep the id of the old one. Stored decks don't need
republishing: the viewer around them belongs to the gallery, not to the decks.

Compare `skills/deck-studio/scripts/delivery_profile.mjs` in the two versions. If
it differs, the decks shown now go on being shown, but selecting any stored
release, even an earlier one, needs a new check with the new version first
([why](../ARCH.md#proof-is-tied-to-bytes)).

**Going back to the old version** needs a step before you switch images, while
the new one still runs: the old one can't show a release that only the new
one accepts. For each deck shown from such a release, select an earlier release
that the old version accepts, then check that the deck opens and that the same
people can see it. Only then switch. If a deck has no such release, or you have
already switched and decks don't open, keep visitors out and bring the new
version back. Don't edit stored releases, and don't restore an old policy file
to get there: it would bring back keys you have revoked.

## Backups and recovery

A volume isn't a backup. Copy the policy with SQLite's
[backup](https://sqlite.org/backup.html), or with the service stopped; a plain
copy of a live file can be broken.

**Restoring an old policy brings back keys you revoked since.** Revoke them again
before anybody can reach the service. Going back to an earlier image restores
neither the library nor the policy.

Railway's pages on [Dockerfiles](https://docs.railway.com/builds/dockerfiles),
[volumes](https://docs.railway.com/volumes),
[their limits](https://docs.railway.com/volumes/reference),
[volume uploads](https://docs.railway.com/cli/volume),
[health checks](https://docs.railway.com/deployments/healthchecks) and
[restarts](https://docs.railway.com/deployments/restart-policy) have the details.
