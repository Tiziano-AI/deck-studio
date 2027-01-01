# Install, update and remove

Most people need only the two commands in the [README](../README.md#install) and
a first request: the skill checks its own tools and installs what is missing.
This page is for doing it by hand, for managed computers and for when something
fails.

## What you need

| | |
| --- | --- |
| Host | Codex or Claude Code, with plugins, and permission to run commands |
| System | macOS, or Linux on x64 or ARM64. Windows isn't supported: nobody has made it work there. |
| Node.js | 24.x (24.24.0 or later) or 26.x (26.15.1 or later), with npm |
| Python | 3.9 or later |
| Also | Git for the plugin, `unzip` for the browser, network access for both |
| PowerPoint checks | LibreOffice and Poppler (`soffice`, `pdftoppm`, `pdffonts`), which you install yourself |

Making the PowerPoint needs neither of those two. They turn the finished file into
pictures, so that every slide can be looked at before you get it.

Node releases older than these miss security fixes; the tools refuse to run on
them. No account, API key or Microsoft Office is needed.

## Install

The plugin is `deck-studio@tiziano-ai`, from the
[Tiziano AI catalog](https://github.com/Tiziano-AI/plugins). Skip the first
command if you already have that catalog.

**Codex**

```bash
codex plugin marketplace add Tiziano-AI/plugins
codex plugin add deck-studio@tiziano-ai --json
```

**Claude Code**

```bash
claude plugin marketplace add Tiziano-AI/plugins --scope user
claude plugin install deck-studio@tiziano-ai --scope user
```

Start a new chat afterwards. Call it with `$deck-studio:deck-studio` in Codex or
`/deck-studio:deck-studio` in Claude Code, or just ask for a deck. If another
plugin or a separate skill has the same name, look at which package your host
opened, and disable the one you don't want through the host.

Keep your decks outside the plugin's folder: the host can replace that folder at
any time.

## Prepare the selected package

The first deck does this for you. To do it ahead of time, find the folder your
host installed: `installedPath` in Codex's result, or the entry in
`claude plugin list --json`. Then:

```bash
node "/absolute/installed/package/skills/deck-studio/scripts/setup_runtime.mjs" --check
```

It changes nothing. It verifies the packages, starts the browser and makes a
small test file of each kind in memory. `"ready": true` without a `note` is all you
need; otherwise `reason` says what is wrong and `next` what to do. The note tells of
a setup that is running or [was cut off](#when-a-setup-was-cut-off).

| `reason` | Meaning | Do |
| --- | --- | --- |
| `runtime_missing`, `runtime_outdated` | Not installed yet, or left from another version | The same command with `--install` |
| `sandbox_refused` | The system won't let the browser protect itself | Ask the computer's administrator ([below](#when-the-system-refuses-the-browser)) |
| `unsupported_node` | This Node.js is too old, or a line the tools don't know | Use one listed above |
| `launch_failed` | The browser is there but doesn't start | Read its own message. On a fresh Linux the system libraries it needs are usually missing: `deb.deps` and `rpm.deps` in the browser's own folder list them |
| `probe_failed`, `package_invalid`, `install_failed` | Something in the package or the download is wrong | Read `error` and repair the cause |
| `setup_running` | Another setup is at work here, or one was cut off | [See below](#when-a-setup-was-cut-off) |

`--install` downloads the locked npm packages and one exact version of Chrome for
Testing into the package, and touches nothing else on the computer. It doesn't
use your own Chrome. It prepares everything beside the runtime you have, swaps the
two, and checks the new one in place; if that fails, the old one goes back. A deck
being made during the swap can fail and has to be made again. The package must be
writable for setup, not for making decks.

`--rebuild` replaces a runtime whose files are damaged although their versions
look right. Use it only once you know that is the cause; it won't change what the
operating system refuses.

## When a setup was cut off

One setup runs in a package at a time, in the folder `.runtime-setup`. Stopping it
puts everything back. If it is killed, its downloads end with it, but that folder
stays, as it does when the power goes: a working runtime can still be used, but no
new setup starts. Nothing repairs itself, because no program can be sure that the
other setup is dead. You can:

1. If a setup is running, on this computer or another one that shares the folder,
   let it finish. Until then it can still put the earlier runtime back, so a
   `"ready": true` from before its end doesn't count. The process number in the
   message is a hint, not proof: another program can have it by now.
2. Otherwise run `--check`. If it says ready, delete `.runtime-setup`. If it names
   something that this computer lacks, such as a system library or a supported
   Node.js, repeat the check once that is there, or on a computer that has it: the
   runtime may be good.
3. If it isn't ready, look for `.runtime-setup/previous_node_modules`. If it
   exists, delete `node_modules`, if that is there, and move `previous_node_modules`
   to its place. Then delete `.runtime-setup` and run setup again.

The commands print the same steps with the real paths. After `sandbox_refused`,
do everything but run setup again: the administrator comes first.

## When the system refuses the browser

Chrome runs each page in a sandbox. Some systems, among them Ubuntu 24.04 with
AppArmor, don't let a downloaded browser create one, and setup reports
`sandbox_refused`. Reinstalling doesn't help, and Deck Studio never turns the
sandbox off: a deck's page would then run without protection.

On a Mac this happens when the command itself already runs inside a sandbox, such
as the one an agent works in: macOS allows none inside another. The person at the
computer decides whether their agent may run these commands outside it.

On Linux the computer's administrator decides whether to allow this browser, and how.
[Chromium's notes on AppArmor](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)
and [Ubuntu's explanation](https://discourse.ubuntu.com/t/understanding-apparmor-user-namespace-restriction/58007)
describe the choices. Two things to know when deciding:

- Permission attached to a path covers whatever file is put there, and the
  plugin's folder is writable by its user.
- Every new plugin version, and every new browser, has a new path, so the
  decision has to be made again after an update.

Run the check as the same user, and from the same place, as the agent that will
make decks: another shell can have another `PATH`, Node or permissions.

## Update

The [catalog's update instructions](https://github.com/Tiziano-AI/plugins#update)
have the commands for both hosts. In Codex, updating the catalog can reinstall
every plugin from it, also by itself at startup, and with it the prepared
runtime can go. After any update start a new chat; the next deck prepares what is
missing.

## Remove

```bash
codex plugin remove deck-studio@tiziano-ai --json
claude plugin uninstall deck-studio@tiziano-ai --scope user --keep-data
```

The plugin goes, with its browser and packages. Your decks stay where they are,
and so does a gallery you host: [stopping it](HOSTED_DEPLOYMENT.md) or closing
its keys is separate. Leave the shared catalog if you use other plugins from it.
