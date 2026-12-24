# Installation and distribution

Deck Studio packages communication guidance, 56 visual systems and a local
HTML/render/PDF and native editable PowerPoint producer. Ordinary deck delivery
includes all three formats; local files are a complete result. The optional
audience gateway is a separate service that you configure and operate; installing
the plugin neither deploys it nor publishes your content.

## Package identity

| Item | Identity |
| --- | --- |
| Product / publisher | Deck Studio / Tiziano AI |
| Plugin name | `deck-studio` |
| Source repository | [`Tiziano-AI/deck-studio`](https://github.com/Tiziano-AI/deck-studio) |
| Shared discovery catalog | [`Tiziano-AI/plugins`](https://github.com/Tiziano-AI/plugins), named `tiziano-ai` |
| Installed plugin ID | `deck-studio@tiziano-ai` |

The plugin lives at the repository root, with portable `plugin.json`, native
`.claude-plugin/plugin.json` and `skills/`.
The shared catalog owns host-specific discovery entries and pins the selected
release. The `package.json` files are marked private; native Git installation
does not require npm publication.

## Requirements

Local authoring needs a host with native plugin support and a local executor,
Node.js 24.x (24.24.0+) or 26.x (26.15.1+), npm, Python 3.9+ and write access to
the selected plugin package.
Git-based installation also needs Git and access to the catalog
and product repositories. Explicit runtime preparation downloads the locked npm
dependencies and Chrome for Testing 160.0.8195.19. No API key, hosted account or
gateway is required. The locked `@puppeteer/browsers` downloader acquires that
exact official CfT version into the package-owned browser directory, not
Playwright's own bundled build or a personal Chrome installation. Acquisition
requires `unzip` on Linux/macOS or `tar.exe` on Windows; it does not install OS
packages.
Windows is not a qualified producer platform. No release has run there, and a
reading of the source expects setup to fail on it: setup looks for npm's
JavaScript entry only where Unix installations place it and stops its child
processes by process group, and the browser check reads a version line that
`chrome.exe` does not print.
Setup refuses unsupported release lines, prereleases and versions below their
line's security floor before installing. The floors are 24.24.0 and 26.15.1.
Node 26.15.1 fixes memory corruption when `JSON.parse()` rejects certain
malformed input
([CVE-2026-143945](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability),
critical), which affects every earlier 26.x release and not the 24.x line. Node's
release index does not flag 26.15.1 as a security release, so check the
vulnerability posts as well as that index when reviewing a floor.
Both floors also include the
[Node.js December 2026 security releases](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).
For the producer, their relevant part is the bundled undici that setup's metadata
fetch uses. They fix a client crash when a server closes the connection
while a large response is held back under backpressure (24.x,
[CVE-2026-141997](https://github.com/nodejs/undici/security/advisories/GHSA-h5rf-4xrf-76mc))
and unbounded reconnection to a hostile HTTP/2 server (26.x, whose undici
negotiates HTTP/2 by default,
[CVE-2026-137987](https://github.com/nodejs/undici/security/advisories/GHSA-w33r-f3gw-3gch)).
They also harden TLS identity checking and session reuse (CVE-2026-143943 among
them) in cases that setup's own requests do not exercise.
A higher major number alone does not establish that those fixes are present.
Node 25 is [end of life](https://nodejs.org/en/about/previous-releases).
New release lines need an explicit security-floor review rather than inheriting
the floor of an older major. The self-hosted gateway runs on the 26.x line
only, with the same 26.15.1 floor. It parses JSON request bodies only after
accepting the management credential, so an audience cannot send it the input
CVE-2026-143945 needs. Its HTTP server also takes the llhttp
9.5.0 update and the fix for CVE-2026-144283, which stops a server from
handling requests on a socket the application has destroyed, and its access
CLI uses the same undici.

Browser selection has one owner, `skills/deck-studio/scripts/browser_contract.mjs`.
Explicit setup verifies the SHA-256 of its
[versioned official metadata](https://googlechromelabs.github.io/chrome-for-testing/160.0.8195.19.json)
before acquisition. This pins metadata identity, not an independently published
archive SHA-256. Rendering checks the exact package-owned browser version and
enables Chromium sandboxing. No download runs during render/export, and no
moving `stable`/`latest` executable or personal/shared-cache fallback is used.
Linux also needs an OS policy that permits this executable to create its
sandbox; downloading an ARM64 browser does not establish runtime readiness.
On Ubuntu 24.04, a package-local Chrome can be outside the distribution's
AppArmor allowance. A `No usable sandbox` refusal needs an administrator's
diagnosis and, where required, a separately approved security-policy change;
reinstalling dependencies or disabling sandboxing is not the resolution.
See [Linux ARM64 runtime readiness](LINUX_ARM64.md) for consumer-environment
checks, sandbox-policy diagnosis, runtime retention and production acceptance.

To change the browser, review that exact version's official metadata, which
must keep every platform the downloader can select (Linux x64 and ARM64, macOS
x64 and ARM64, Windows 32- and 64-bit). Update the version, metadata URL and
digest together in the browser contract, then rerun synthetic render/export
qualification. Every later release moves the pin to the Chrome for Testing
Stable version current at that time, by this procedure, when that version is
newer than the pin. The pin never moves back to an older browser.

The pin is 160.0.8195.19, the Stable version in Chrome for Testing's
[last-known-good list](https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions.json)
on 9 December 2026. It replaces 159.0.8154.59. Chrome released this build that
day as an
[early stable update](https://chromereleases.googleblog.com/2026/12/early-stable-update-for-desktop_01645175185.html)
to a small share of Windows and macOS users, while its Linux stable channel
still served 159: the pin follows Chrome for Testing's Stable label, which can
run ahead of Chrome's full rollout. By 12 December the label had returned to
159, and on 24 December it named 159.0.8154.112, so 0.2.11 keeps 160.0.8195.19,
still the newest build of 160. Playwright's own bundled Chromium
(161.0.8219.4 in Playwright 1.66.1) is not used.

npm audit reads only the lockfile, so it sees neither these browser bytes nor
the packages that Playwright bundles inside `playwright-core`. Check both at
each refresh; for the bundle, compare the packages named in `playwright-core`'s
license files with the published advisories. Playwright 1.66.1, the latest
stable release on 24 December 2026, bundles one package that an advisory covers:
hono 4.13.16
([GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m), low),
in adapters for AWS Lambda that Deck Studio does not use. The 1.65.2 locked by
0.2.9 bundles six such packages, two of them with high-severity advisories.

0.2.11 asks for a look drawn further from the deck's own subject, while each
figure keeps the form that reads fastest. Before adopting it, judges from
another model family compared four decks made with the new guidance against four
made with the old, each pair in both orders and without knowing which was which.
They preferred the new look for all four requests; for usefulness they preferred
the new deck for two and were split on the other two. That is one deck per
guidance and request, on requests chosen because an earlier wording had lost or
only tied on them, so it supports this change and measures nothing wider.

The native PowerPoint builder now writes a paragraph's settings once, where the
file format allows them, and refuses a shape name PowerPoint does not know:
PowerPoint for Mac offers to repair a file that has one. Its files are now
compressed. The render also uses the typefaces inside PowerPoint for Mac where
the app is installed, and its report names the families it did not have.
Three existing decks, 22 slides, rebuilt with this version rendered exactly as
before, and PowerPoint for Mac 16.118.1 opened two of them without offering a
repair. PowerPoint for Windows and on the web were not tried.

0.2.10, which was not published on its own, raised the Node 26 floor to 26.15.1
and had the gateway and its access CLI enforce it when they start. It moved
Playwright to 1.66.1 and `@puppeteer/browsers` to 3.3.3 and kept 0.2.9's browser.
The browser's first start may take a minute instead of ten seconds: a new copy
waits for the operating system's scan, and on a loaded Mac setup reported that
wait as `launch_failed`. In decks made from 0.2.11 on, clicking an on-screen
control no longer stops the keyboard and presenters' clickers.

Source qualification of 0.2.11 on 24 December 2026 ran in a macOS arm64 source
checkout, once on each official Node.js build at the floors, 24.24.0 and 26.15.1.
On both, explicit setup prepared the runtime from nothing in a copy of the
package: it launched Chrome for Testing 160.0.8195.19 with its sandbox on,
rendered a screenshot and created PDF and native PPTX files in memory. These
Development gates in the [README](../README.md#development) passed on both,
against that copy: 51 setup regressions, 23 proof-identity tests, 21 native
PowerPoint tests with the producer integration and LibreOffice rendering
enabled, 18 runtime tests including the actual QA/PDF CLIs and their refusal
paths, and 6 delivery and viewer-gateway tests. The product validator, 8
template-index tests and 97 Python unit tests, which do not run the producer,
passed once. The 118 gateway server tests passed on 26.15.1, the gateway's only
line.

Some checks were made for earlier releases and not repeated. For 0.2.10, a
native arm64 image build accepted the current `node:26-bookworm-slim` base and
refused `node:26.15.0-bookworm-slim`, and four existing decks rendered through
the runtimes of 0.2.9 and 0.2.10 gave 80 desktop and phone screenshots,
identical byte for byte. For 0.2.9, the package was placed in the plugin cache
of an isolated Codex CLI 0.177.3 without network access, where a local stub
recorded the request and stood in for the model. When a message named the skill,
the entry file arrived whole with all its links; 0.2.8's lost its last 4,684
bytes, including runtime setup, QA, PDF export and publishing. This shows what
the model is given, not how it acts on it. For 0.2.8, a ten-slide deck was
rendered, exported and rebuilt in HTML, PDF and native PowerPoint, and one slide
was inspected in each format.
These are source and synthetic checks, not a plugin refresh, installation
activation or hosted gateway deployment.

The HTML PDF producer renders slides as images. Native PowerPoint generation
uses locked PptxGenJS in the same package, without an OpenAI-only artifact runtime
or a PowerPoint installation. Its render inspection needs separately available
LibreOffice and Poppler; setup does not install system applications. Fonts must
be available in the renderer and on recipients' machines unless the file embeds
them. The producer does not promise font embedding or arbitrary HTML/PPTX import.
Use the appropriate document capability for semantically accessible documents.

## Codex

Use the CLI for the Codex installation that will produce decks. Skip the
first command if `tiziano-ai` is already registered. Keep your decks outside
the plugin directory: Codex can [replace it at startup](#update-or-remove-one-installation).
For a newer catalog or plugin, follow those update instructions first.

```bash
codex plugin marketplace add Tiziano-AI/plugins
codex plugin add deck-studio@tiziano-ai --json
codex plugin list --marketplace tiziano-ai --json
```

Check the plugin ID `deck-studio@tiziano-ai`, version and enablement. Use
`installedPath` from the `plugin add` result to
[prepare the selected package](#prepare-the-selected-package). Do not guess
a cache path or prepare a different checkout.

Refresh the desktop host as it requires and use a new chat to check discovery.
The skill is namespaced as `$deck-studio:deck-studio`. Verify its plugin ID and
package root if another marketplace or standalone skill supplies Deck Studio.
When a message names a plugin skill, Codex gives the model at most the first
8,000 bytes of its `SKILL.md`. Deck Studio's fits from 0.2.9; earlier versions
are cut, and Codex warns that the skill was truncated.
Discovery alone is not runtime readiness: verify that the selected package's
prepared runtime remains present and passes `--check` after native host
initialization. An earlier successful setup receipt does not establish that
the current consumer still has those dependencies or Chrome.

## Claude Code

Skip the first command if `tiziano-ai` is already registered. To refresh
the catalog or an installed plugin, use [Update](#update-or-remove-one-installation).

```bash
claude plugin marketplace add Tiziano-AI/plugins --scope user
claude plugin install deck-studio@tiziano-ai --scope user
claude plugin list --json
```

These commands select the user scope; choose another native scope only when
that is the installation you intend to manage. Inspect the exact plugin ID, version
and installation record, resolve its package root, then continue with
[Prepare the selected package](#prepare-the-selected-package).

Reload plugins or restart Claude Code as the host requires. In a new session,
invoke `/deck-studio:deck-studio` and verify that it resolves to the intended
package rather than a competing installation.

## Prepare the selected package

Replace `/absolute/installed/package` with the package root returned by your host:

```bash
node "/absolute/installed/package/skills/deck-studio/scripts/setup_runtime.mjs" --check
```

Only when the result's reason is `runtime_missing` or `runtime_outdated`:

```bash
node "/absolute/installed/package/skills/deck-studio/scripts/setup_runtime.mjs" --install
```

`--check` verifies that every lockfile package, transitive ones included, is
installed at its locked version inside this package and that no package the
lockfile does not name sits where npm places packages in its `node_modules`,
then launches the package-local Chrome for Testing with sandboxing enabled,
renders a probe and creates in-memory PDF and native PPTX files. It compares
each package's installed version with the lockfile, not the files inside the
package, and does not look for a `node_modules` directory where npm never
writes one, such as inside a package's subdirectory or in the package's
`scripts`. So a package whose files were damaged by hand, or such a directory
added by hand, can still read as ready, which `--install` then returns
unchanged; a reinstall always builds a complete new `node_modules`. It does not
check Python availability; verify Python 3.9+ separately. A failed check names
its `reason`: `runtime_missing` and `runtime_outdated` (a package, a file it
loads or the browser absent; a package with another version or a malformed
`package.json`; a package the lockfile does not name; the browser at another
version; leftover dependency `SKILL.md` files; or a `.runtime-staging-*`
directory left by an install that is no longer running) call for `--install`;
`sandbox_refused` stops for the host administrator; `unsupported_node`,
`package_invalid`, `launch_failed` and `probe_failed` stop for diagnosis.

`--install` first refuses an unsupported Node.js (`unsupported_node`), or a
package whose `package.json`, lockfile, `SKILL.md` or `node_modules` entry is
invalid (`package_invalid`), before it locks or changes anything. It then
holds the package's install lock, a `.runtime-install.lock` directory, and
runs the same check in a fresh process. It returns a ready result,
`sandbox_refused` or `package_invalid` without reinstalling. Otherwise
it prepares a new runtime in a `.runtime-staging-*` directory beside the
current one: `npm ci` with lifecycle scripts disabled, using the npm of the
Node.js that runs setup or, failing that, the first npm on `PATH`, always run
by that Node.js; then the exact package-owned Chrome for Testing version. It
verifies the new tree, swaps it in with two renames, removes the old one and
checks again before releasing the lock. A new tree whose browser cannot run on
this host is swapped in as well, so this and later checks report
`launch_failed`, with the browser's own error output or the operating system's
refusal to start it, rather than a missing runtime. A failure of the install
itself, or a runtime still missing or outdated after it, reports
`install_failed`. It does not borrow another installation's Playwright or
browser cache. The plugin root is dependency-free; the producer's manifest and
lockfile live in `skills/deck-studio`.

A second install started meanwhile waits for the lock for up to 15 minutes and
then returns the check of the runtime the first install left, reinstalling only
if that runtime is still missing or outdated. Interrupting or killing an
install also stops what it started: npm, the browser download and the browser a
check launched. An interrupted install removes its staging directory and
releases the lock, and the next install removes what a killed one left. The
lock is held while its directory contains the holder's owner record, which
names the holder's process, hostname, PID namespace and boot (Linux's boot ID
or macOS's boot session UUID); an empty lock directory is free. A lock taken
in an earlier boot of this host is taken over, and so is one whose process has
ended on this host. A record of this host's current boot counts as this host's
under any hostname; where either side has no boot identity, the hostname and
the process decide. A lock held from another host,
from another PID namespace (such as a container sharing the package), with an
unreadable owner record or by a process still running is never taken: after
the wait, the install fails and names the lock directory to remove if no
runtime install is running. Two machines that share the package under one
hostname are taken for one host. Between the two renames `node_modules` is
briefly absent: a check at that instant reports `runtime_missing`, and the
install it prompts waits for the lock and returns the ready runtime. A deck
production already running from the replaced tree can fail and must be rerun.
Setup does not install or copy global skills, change native plugin
configuration, remove predecessors, start services or publish anything. Native
hosts, not this setup script, own installation.

The producer locks Playwright, pdf-lib, PptxGenJS and JSZip, the library
PptxGenJS writes its files with. Its scoped npm override keeps PptxGenJS 4.0.1
while replacing that release's `image-size` 1.x dependency with 2.3.0, which
includes the fixes for GHSA-5p2g-fcmc-qvqq and GHSA-w3rx-r6r6-pgpr. PptxGenJS's
published JavaScript does not call that helper; native image embedding is
nevertheless covered by the producer integration test. Reassess the override
when PptxGenJS updates its own dependency declaration.

A first request can be:

> Turn these notes into a decision deck for leadership. Resolve what is missing,
> build it, and give me the checked local deck. Do not publish it.

Successful setup establishes the producer runtime, not the communication quality
of a future deck. Follow the packaged skill to inspect every slide and navigation
before delivery.

## Update or remove one installation

**Codex cannot limit a marketplace upgrade to Deck Studio.** When the
`tiziano-ai` catalog changes, Codex can reinstall every configured plugin
from it, even disabled ones. This can happen at startup without a manual
upgrade. Even if Deck Studio's version stays the same, you may need to
prepare its dependencies and Chrome again.

Check [the shared update instructions](https://github.com/Tiziano-AI/plugins#update)
and `codex plugin list --marketplace tiziano-ai --json` first. Run the upgrade
only if you need it and can allow every affected plugin to be reinstalled.

```bash
codex plugin marketplace upgrade tiziano-ai
codex plugin list --marketplace tiziano-ai --json
```

Check for errors and review the affected versions. If Deck Studio still
needs installing, use [`plugin add`](#codex) without adding the marketplace again.

**Claude Code:** update the intended scope. If this is the first install, use
[`plugin install`](#claude-code) instead of `plugin update` after refreshing.

```bash
claude plugin marketplace update tiziano-ai
claude plugin update deck-studio@tiziano-ai --scope user
claude plugin list --json
```

**After either update**, finish all catalog changes before preparing the
runtime. Resolve the package the host now selects and
[run its setup check](#prepare-the-selected-package). Use `--install` only for
`runtime_missing` or `runtime_outdated`. Reload plugins or start a fresh chat
and check that package again after initialization. This also applies when
another plugin's update replaced Deck Studio. A successful check cannot
guarantee retention after the next refresh.

A new plugin version or browser pin puts Chrome at a new executable path.
A sandbox allowance attached to the earlier path needs its administrator's
decision again ([Linux ARM64 runtime readiness](LINUX_ARM64.md)).

To remove only Deck Studio from **Codex**:

```bash
codex plugin remove deck-studio@tiziano-ai --json
```

Or from **Claude Code** at user scope:

```bash
claude plugin uninstall deck-studio@tiziano-ai --scope user --keep-data
```

The native host manages its registration, package cache and package-owned runtime.
Another installation scope can remain enabled. Do not remove the shared
`tiziano-ai` marketplace to uninstall one product. Your decks, PDFs, external
libraries, policy stores and independently running gateways remain. Stopping a
service or revoking audience keys is a separate operation.

## Competing installations

If another marketplace or standalone skill also supplies Deck Studio, inspect
the plugin ID and package root selected by the host. The skill invocation alone
cannot distinguish two enabled plugins with the same namespace. Disable or
remove only the installation you intend to replace, through its native host,
then check discovery in a new chat. Already-open chats may retain older guidance.

## Optional gateway

Self-hosting additionally requires Node.js 26.x at least 26.15.1, Python 3.9+, an
explicit external artifact library, a separate SQLite policy path and an
independent management bearer. Production needs HTTPS, durable storage and one
gateway writer. Plugin setup does not prepare these destinations or grant audience
access. See [hosted deployment](HOSTED_DEPLOYMENT.md) and the packaged
[publishing guide](../skills/deck-studio/references/publishing.md).

## Host references

The portable manifest and catalog layout follow the
[official OpenAI documentation](https://developers.openai.com/plugins/build/plugins).
Claude Code's [command reference](https://code.claude.com/docs/en/plugins/cli-reference)
and [manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference)
describe its native lifecycle and package identity. Check your installed host's
command help when a command or scope is unavailable; do not substitute manual
cache or configuration edits.
