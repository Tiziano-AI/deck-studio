---
name: "deck-studio"
description: "Decks: create, revise and publish communication decks as HTML, PDF and native editable PowerPoint. Start from a vague request, approved content, an existing deck or an accepted release. Shape narrative and evidence. Publication targets the Decks library; not generic websites, format-only document edits or unrelated hosting."
---

# Deck Studio

Make the communication work for its receiver: a live audience can follow the
argument, a reader can understand it without a narrator, and either can see the
intended next step. Read each guide linked below in full before the step it
covers.

**Decks emits the trifecta: HTML, PDF and native editable PPTX.** Deliver all
three for an ordinary deck request; the user does not need to name PowerPoint
or ask for an export, and only an explicit narrower instruction changes that. A
missing producer or renderer leaves that output unfinished: do not silently
substitute another format or call the delivery complete. A finished local deck
is a complete outcome when publication was not requested.

## Start at the useful point

Use what the user supplied. A vague request needs enough understanding of
audience, what the audience already knows, outcome, live versus async use, and
evidence to choose a story and a register: read
[communication.md](references/communication.md) and the diagnostic sections of
[DECKS.md](DECKS.md). Approved content needs composition, in the register it
names or its audience calls for. An existing deck needs inspection of the
requested change. An accepted release needs admission and publication, not a
new interview or redesign. Stop at analysis when analysis is the request.

Ask only when a missing answer changes meaning, audience risk, artifact choice
or authority. Settle routine narrative and visual details without a
questionnaire, approval round or preview gallery; a supplied lock or explicit
review checkpoint still binds. Text accessibility, searchable PDF, document
needs or a supplied PowerPoint whose own masters must survive can change the
production route: read [artifact-routing.md](references/artifact-routing.md).

## Prepare the runtime

For `<skill>`, use this package's path as the host resolves it, or its source
directory, never the caller's own scripts or dependencies. Run
`node <skill>/scripts/setup_runtime.mjs --check` before producing. Run
`--install` only when the result's `reason` is `runtime_missing` or
`runtime_outdated`; it downloads the locked packages and Chromium into this
package and changes nothing else. On `sandbox_refused`, stop for the host
administrator; on any other reason, do what `next` says.

## Keep one semantic source

Build all three outputs from one source of meaning: the approved outline, brief
or deck, or a compact one you write with audience and register, thesis,
sequence, headlines, claims and evidence, qualifications, and ask. A user lock
is fixed; otherwise reopen the source when composition needs it and carry the
change through every output
([revision](references/communication.md#one-source-through-revision)). Write
slide lines in the voice the audience will receive, and keep a limitation they
need beside its claim. Proof limits, work status and guardrails stay backstage:
a guardrail is kept by what the slides leave out, never by stating its negation.

## Compose for the real material

Take the look from the subject before any catalog system. When the deck
already has a look, the user names a system or the audience requires its house
template, keep that look unless a concrete conflict needs discussion. Of the
steps below, only step 4 then applies: build the hardest slide in that look
first, to test it.

1. Enter the subject's own world: the occasion, its stakes and the room, screen
   or printed page the deck serves; the objects, documents and instruments its
   people handle, with their colors, surfaces and lettering; their vocabulary
   and units; the forms their evidence already takes; and its rhythm, what is
   dense and what stands alone.
2. Conceive two directions you would gladly ship, each drawn from that world
   and decided whole: background, lettering, color roles, page structure, how
   evidence is drawn, and how a sparse slide (a lone statement, a short list,
   the ask) holds the stage. Say what each would show on the hardest slide that
   the other cannot; a flip or recolor of one layout is not a second direction.
   Turn that world into graphic craft, not props: a borrowed form encodes
   something and claims only what the source gives (a calendar claims dates).
   It sets the look, not every figure: comparisons, mechanisms, places and
   dense slides keep the form that reads fastest. "Clean", "modern" or a genre
   name decides nothing.
3. Check both against a model's first answers, each right somewhere: a white
   page, a neutral sans and one accent for a working paper its readers will
   mark up; cream paper, a serif and tracked mono labels for an editorial long
   read; a black stage or dark interface with bright accents for a reveal in a
   dark room; neobrutalist outlines and hard shadows for loud poster material;
   corporate navy, cyan and Arial for a required house template; equal numbered
   cards or 2×2 tiles for truly parallel items; big numbers, or a mark per
   unit, when the count alone is the point; a plain bar chart for one simple
   series. Keep one only where you can name what in the subject calls for it.
   Dodging them is no better: an opposite, or anything unlisted, can ignore the
   subject too.
4. Build the hardest content-bearing slide, usually evidence, a comparison, a
   diagram or a dense reading page rather than the cover, in each direction.
   Author and render them as described below, after the runtime setup check,
   and keep the one the renders show serves this audience and evidence better;
   [visual acceptance](references/visual-acceptance.md) records what it was
   tested against. If a new look would suit an unrelated subject just as well,
   push it further before building the rest.
5. Only then may [the catalog](templates/README.md) or `templates/index.json`
   speed the rest: use a system that already fits the direction and the hard
   slide, adapt one, or continue with a custom system
   ([template selection](references/template-selection.md)).

Read [composition](references/composition.md) for hierarchy, density and pacing,
and [visual assets](references/visual-assets.md) when imagery, screenshots,
diagrams, charts or brand references carry the message. Plan the three outputs
together. Before authoring HTML read [deck-runtime.md](references/deck-runtime.md);
before authoring PowerPoint read [native-pptx.md](references/native-pptx.md) and
build native slide objects in the same direction, never slide images.

## Inspect, repair, deliver

From the deck folder:

```bash
python3 <skill>/scripts/validate_deck.py deck.html
node <skill>/scripts/render_qa.mjs deck.html --out proof
```

[Rendered QA](references/rendered-qa.md) explains the report. It supplies
signals, not the judgment: inspect every slide yourself at its intended reading
size, compare it with the source and try the navigation. Repair, rerun, record
[visual acceptance](references/visual-acceptance.md). Inspect the exported PPTX
separately and [export the PDF](references/pdf-export.md), whose pages are
images. Without inspection, call the deck an unaccepted candidate.

Deliver links to all three files, brief navigation guidance and the limitations
that matter.

## Publish only when requested

Creating a deck never authorizes hosting it. Obtain explicit authorization for
the exact library and audience before a provider mutation, public grant or key
delivery. Read [publishing.md](references/publishing.md), also for the link to
share and the hosted viewer's controls, and
[release-bundle.md](references/release-bundle.md) before capturing proof: a
release needs QA and PDF captured with `--delivery library`.
