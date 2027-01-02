# Composition: turning the argument into slides

Read this before building the first slide, and again when a deck reads poorly
although nothing is technically broken.

## Give each slide a job and a dominant relationship

The slide's job may be to establish a fact, explain a mechanism, compare viable
options, show change, orient a section, or invite an exercise. Choose the visual
form from that relationship: a timeline for sequence, aligned columns for
comparable alternatives, an annotated chart for quantities, a diagram for a
mechanism, a large image when a specific thing must be seen.

Make the intended first read evident through scale, position and contrast. The
headline gives the point, the dominant visual or evidence carries it, and
supporting text resolves ambiguity. Equal-sized boxes imply equal importance;
arbitrary card grids can erase the argument. Proximity implies grouping and
arrows imply a relationship, often a cause or flow. Do not draw those claims
unless the source supports them.

The form that gives a deck its look rarely suits every figure in it. A
surveyor's staff reads depths across a water company's deck and is a poor axis
for its budget. Where the audience compares amounts, follows a mechanism or
needs to recognize a real thing, draw that directly, in the deck's own colors
and lettering, and let the slide be plainer.

## Density and type size

A speaker-led slide can reveal one idea at a time and leave explanation to
speech. The moment a talk turns on gets a slide to itself, with the one thing the
speaker needs to tell it. A reading slide needs the claim and its evidence together, and the
implication when the reader would not draw it. High density can be excellent if
the hierarchy and reading order stay clear; a sparse slide fails a costly
decision when the evidence is missing.

How large text must be depends on who reads it from how far away. Settle that
before you build and write it in the page, as `data-viewing-distance` on `<body>`:
the distance of the farthest reader in picture heights, or `alone`. If nobody has
told you, assume it and say so when you hand over.

| The farthest reader | `data-viewing-distance` | What people must read | The smallest label |
| --- | --- | --- | --- |
| In the last row of a hall | `6` | 64 px | 42 px |
| In the last seat of a meeting room, or in a call, where the slide is a window on a laptop | `4` | 44 px | 28 px |
| Somebody alone, at their own screen and pace | `alone` | 24 px | 24 px |

Whoever reads alone can lean in and take their time, so the size of print in a
book is enough. People who watch while somebody talks can do neither: for another
distance count 11 px and 7 px for every picture height, never less than 24. A label
is a few words that name something, such as the places along a chart's axis. A
sentence is never one, however small its job, nor is a figure or condition the
decision rests on. Only a source line that nobody needs from their seat may be
smaller. The pixels suit ordinary faces. What counts is the letters: the check
measures those of your face and names every text too small for the reader the page
states.

This comes before any size given elsewhere, a ready-made style's included: those
are drawn for somebody who reads alone. Use few type sizes, stable alignment and
consistent spacing, so the reader can tell argument from detail.

If content does not fit, first remove redundancy, redistribute emphasis or split
a compound slide without losing its sequence. Shrinking everything disguises a
structural problem. Removing a qualification to fit changes the meaning, so
change it in the source first, if that is yours to change. Stating a
qualification once, where it applies, is not removing it.

## Direction and rhythm

A concrete direction is traced to its subject: a kitchen-hygiene course might
color each food group as the kitchen's chopping boards already do, while a
festival's sponsor pitch might set stage times in the running-order grid the
festival prints and give each light slide one act at poster scale. Restrained
typography and high information density can carry authority; a cinematic crop and
generous silence can make a reveal memorable. Neither is universally better. A
sparse slide is a few elements at full strength, held by scale, proportion,
framing or an area of color, not small copy left on an empty page.

Lettering carries a subject as much as color does, and a safe system sans is a
choice too. Ship a licensed font file beside the deck (the PowerPoint
[carries it along](powerpoint.md#typefaces) if its license allows editing).
Without a download, the ready-made styles' `fonts/` folders hold openly licensed
ones; take the license file too. Check that the face has the letters the deck's
language needs, and signs such as → and ≥.

Let rhythm follow the argument: a section change may need a pause; a comparison
needs stable structure; a sequence may reuse a layout so the changing element is
unmistakable. Repetition is useful when it teaches how to read the deck.
Variation earns its place when the slide's job changes. Decorative gradients,
badges, blobs and cards should not replace hierarchy, the meaning of the data or
the brand.

Color must work beyond hue alone: pair risk or category colors with labels,
symbols or position, and keep enough contrast. Use motion to stage
understanding, and make sure the slide says everything once it stops, because
the PDF and the PowerPoint show only that state.

## Images, charts and diagrams

| Role | Typical form | What it owes the audience |
| --- | --- | --- |
| Evidence | Product screenshot, chart, photograph, excerpt | The real thing, with its source, date, scale and context. Never present a generated exhibit as observed. |
| Explanation | Diagram, workflow, annotated visual | True relationships, with simplifications labeled. |
| Atmosphere | Photograph, texture, illustration | Support for the direction without implying a fact nobody observed, and without hurting readability. |
| Identity | Logo, product image, brand color | The original file in its real proportions, not an approximation. |

An image with two roles owes both. A generated illustration can explain an idea;
it can't show that a feature, a customer's result or an event exists.

Start from the person's original or the asset's owner. Make every variant from
that original, not from the last variant, or identity and facts drift. Draw
diagrams, charts and icons as inline SVG or HTML rather than as generated
pictures. Respect usage rights: cropping a private source doesn't make it safe
to show. Keep a short note of where each asset came from and what was changed,
beside the source and not in the audience's files; put a credit on the slide
where one is owed.

Crop around the slide's argument, and don't crop away a date, an axis, a
disclaimer or the context that would change what the evidence says. If a detail
is too small, show a marked enlargement instead of an unreadable whole screen.
`object-fit: cover` often suits atmosphere; evidence and logos usually need
their whole shape. Look at the placed result at slide size for contrast,
compression, cut faces and transparent edges.

Charts need units, comparable scales, a baseline and a period wherever those
affect the reading. Diagrams need a clear order of labels and connectors nobody
can misread. Give every image and drawing that carries meaning a short text
alternative.

Fixed slides scale down on a phone; they don't reflow. If people will read on
one, or need captions, transcripts or assistive reading, plan for that
([W3C's advice](https://www.w3.org/WAI/teach-advocate/accessible-presentations/))
or choose [another kind of file](artifact-routing.md).
