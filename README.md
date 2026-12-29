<img src="skills/deck-studio/assets/deck-studio.png" width="72" height="72" alt="">

# Deck Studio

Give your agent notes, a document or an old deck, and get back a presentation
people can follow, read and use. Deck Studio works out what the audience needs
to understand or decide, takes the look from the subject instead of a template,
builds the slides, looks at every one and repairs what's wrong before you see
it.

![Nine slides from nine decks that look nothing alike: a boat full of tulip heads, a suitcase in an airport scanner, a flooded street as an engraving, a quarterly review in flat colors, an orange behind ribbed glass, a night market as a cut-paper poster, two ships at their load lines, a bus driver's eyes in her mirror, and foam numbers cut from a calendar.](docs/images/decks.jpg)

You get the same deck three ways:

- **HTML** to present from: full screen, with keys, a clicker or touch.
- **PowerPoint** to edit and pass on: real text, tables and shapes, looking like
  the slides on screen.
- **PDF** to send or print.

It runs in Codex and Claude Code, on macOS and Linux. The deck is made on your
computer and stays there unless you ask to publish it.

## Install

You need Node.js 24.x (24.24.0+) or 26.x (26.15.1+), Python 3.9+ and Git; to
check the PowerPoint, also LibreOffice and Poppler.

**Claude Code**

```bash
claude plugin marketplace add Tiziano-AI/plugins --scope user
claude plugin install deck-studio@tiziano-ai --scope user
```

**Codex**

```bash
codex plugin marketplace add Tiziano-AI/plugins
codex plugin add deck-studio@tiziano-ai --json
```

Then start a new chat and ask:

> Turn these notes into a deck for our leadership meeting on Thursday. They have
> to choose between the two suppliers.

The first deck takes longer to start, because it downloads its own browser. Say
who the deck is for, what should happen afterwards, and whether you'll present
it or send it. You don't have to choose a template or fill in a brief; it asks
only when an answer would change the deck. If something fails,
[the install guide](docs/DISTRIBUTION.md) explains each message.

## Good to know

- Slides keep their shape and scale to the screen. On a phone they get small;
  they don't rearrange themselves.
- PDF pages are pictures: their text can't be searched or read by a screen
  reader.
- It makes new decks and revises its own. To edit an existing PowerPoint and keep
  its masters or animations, use a PowerPoint tool.
- Its instructions are to name what your evidence doesn't show, never to invent
  a number for it. You know the subject: check the facts before you present.

## Share decks from your own gallery

If you want links instead of files, you can host the gallery that comes with it:
a public page, and private collections that open with a key. Your agent
publishes a deck, decides with you who sees it, and can close it again. A key
can be forwarded, and a downloaded copy can't be taken back. Hosting is optional
and entirely yours: [set it up](docs/HOSTED_DEPLOYMENT.md), then
[publish](skills/deck-studio/references/publishing.md).

## Look inside

[The skill](skills/deck-studio/SKILL.md) is what your agent reads.
[ARCH.md](ARCH.md) explains how the parts fit and why, [AGENTS.md](AGENTS.md) how
to change them, and [PLAN.md](PLAN.md) what is still to come.

The source is [MIT](LICENSE). Bundled typefaces keep their own
licenses, which lie beside the font files. A brand shown in a deck still
belongs to its owner.
