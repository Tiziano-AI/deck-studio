---
name: "deck-studio"
description: "Decks: create, revise and publish communication decks as HTML, PDF and editable PowerPoint. Start from a vague request, approved content, an existing deck or an accepted release. Shape narrative and evidence. Publication targets the Decks library; not generic websites, format-only document edits or unrelated hosting."
---

# Deck Studio

Make the deck work for the people who receive it: a live audience can follow
the argument, a reader can understand it without a narrator, and either can see
what comes next. Read each guide in full when a step sends you to it.

**Every deck is delivered as HTML, PDF and editable PowerPoint** unless the
person asks for less; they don't have to ask for each. You compose it once, in
HTML, and make the other two from that finished page. If one of them can't be
made, say which and why: don't substitute another format or call the delivery
complete. A checked deck on this computer is a complete result; publishing it is
a separate request.

## Start from what you were given

A vague request needs a story before it needs slides: who receives it, what they
already know, what should happen afterwards, whether it is presented or read,
and what evidence exists. Read [communication.md](references/communication.md)
for that, and whenever a revision changes what the deck says. Approved content
needs composition, in the register it names or its audience calls for. An
existing deck needs the requested change, inspected in place. An accepted
release needs publishing, not a new interview or a redesign. When analysis is
the request, stop at analysis.

Ask only when a missing answer changes the meaning, the risk to the audience,
the kind of file or what you are allowed to do. Settle the rest yourself,
without a questionnaire, an approval round or a gallery of options; a review
point the person set still holds. If they need searchable or accessible text, a
document, or a supplied PowerPoint kept with its own masters, read
[artifact-routing.md](references/artifact-routing.md) first.

## Prepare the runtime

`<skill>` below is this package's folder as your host resolves it, never the
caller's own scripts or dependencies. Before producing anything run
`node <skill>/scripts/setup_runtime.mjs --check`. Run `--install` only when the
result's `reason` is `runtime_missing` or `runtime_outdated`: it downloads the
locked packages and a browser into this package and changes nothing else. On
`sandbox_refused`, stop for the computer's administrator; on any other reason,
do what `next` says.

## Keep one source of meaning

Work from the approved outline, brief or deck, or write a compact one: audience
and register, thesis, sequence, headlines, claims with their evidence,
qualifications, and the ask. What the person locked is fixed; anything else you
may reopen when composition needs it, changing the source first and then every
file made from it. Write slide lines in the voice the audience will receive, and
keep a limitation they need beside its claim. Proof limits, work status and
guardrails stay backstage: a guardrail is kept by what the slides leave out,
never by stating its negation.

## Compose for the real material

Take the look from the subject before any ready-made style. When the deck
already has a look, the person names a style or the audience requires its house
template, keep that look unless a concrete conflict needs discussion. A
[ready-made style](references/styles.md) explains itself in its own `style.md`.
Of the steps below, only step 4 then applies, with that one look: build the
hardest slide first, arranged in two ways if one leaves you in doubt. Before
step 4 read
[composition.md](references/composition.md),
[deck-runtime.md](references/deck-runtime.md) and
[check-and-export.md](references/check-and-export.md).

"Build this", said of an example, be it a picture, a page or somebody's slides,
means exactly this, its look and its layouts, with their content, and again only
step 4 applies. Of an example they only like, first tell them what you think they
like about it, and keep that.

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
   [the visual review](references/check-and-export.md#record-the-review) records
   what it was tested against. If a new look would suit an unrelated subject
   just as well, push it further before building the rest.
5. Only then may [a ready-made style](references/styles.md) speed the rest: use
   one that already fits the direction and the hard slide, adapt one, or continue
   with your own.

## Check, repair, deliver

[The same guide](references/check-and-export.md) gives the commands in order:
check, render, look, repair, export the PDF and the
[PowerPoint](references/powerpoint.md), then record the review. The tools find
mechanical faults. Whether the deck works is your judgment: look at every slide
at full size, compare it with the source and try the navigation. A deck nobody
has looked at is a candidate, not a finished deck.

Hand over links to the three files, a line on how to present from the HTML, and
the limitations that matter.

## Publish only when asked

Making a deck never authorizes hosting it. Before you change a library, open a
deck to the public or hand over a key, have explicit permission for that library
and that audience. [publishing.md](references/publishing.md) covers packaging,
access and the link to share.
