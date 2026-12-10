---
name: "deck-studio"
description: "Decks: create, revise and publish communication decks as HTML, PDF and native editable PowerPoint. Start from a vague request, approved content, an existing deck or an accepted release. Shape narrative and evidence. Publication targets the Decks library; not generic websites, format-only document edits or unrelated hosting."
---

# Deck Studio

Make the communication work for its receiver: a live audience can follow the
argument, a reader can understand it without a narrator, and either can see the
intended next step. Carry the request from its actual starting point to the
requested artifact or Decks-library publication. A finished local deck is a
complete outcome when publication was not requested.

**Decks emits the trifecta: HTML, PDF and native editable PPTX.** Produce and
deliver all three for an ordinary deck request; the user does not need to name
PowerPoint or ask for an export. A live editable canvas is not the PPTX file.
Only an explicit narrower user instruction changes the local deliverables.
New library publication always requires the complete trio with its accepted
proof. A missing producer or renderer leaves that output unfinished; do not
silently substitute another format or call an incomplete delivery complete.

## Start at the useful point

Use what the user supplied. A vague request needs enough understanding of
audience, what the audience already knows, outcome, live versus async use, and
evidence to choose a story and a register.
Approved content needs composition, in the register it names or, when it names
none, the one its audience calls for. An existing deck needs inspection of the
requested change. An accepted release needs admission and publication, not a
new interview or redesign.

Ask only when a missing answer changes meaning, audience risk, artifact choice
or authority. Choose routine narrative and visual details within the mandate;
do not require a questionnaire, human content approval, aesthetic approval or
preview gallery merely to proceed. A supplied lock, explicit review checkpoint
or consequential uncertainty still binds. Stop at analysis when analysis is
the requested result; otherwise create the artifact.

For narrative uncertainty use [communication.md](references/communication.md)
and the diagnostic sections of [DECKS.md](DECKS.md). Its archetypes, density
ranges, variants and failure modes are judgment aids, not mandatory outlines.
Plan the three output compositions together. Text accessibility, searchable
PDF, document needs and a supplied PowerPoint whose own masters must survive
can change the production route. See
[artifact-routing.md](references/artifact-routing.md) for those cases.

## Keep one semantic source

Use the existing approved outline, brief or deck as the stable meaning source.
When creating content, establish a compact source containing audience and
register, thesis, sequence, headlines, claims and evidence, relevant
qualifications, and ask. Write its slide lines in the voice the audience will
receive, and keep guidance for the writer (guardrails, corrections, reasons for
a cut, evidence classes) in a separate backstage part.
Reuse it through composition, revision and review; do not create a separate
ceremony or duplicate lock on every pass.

An explicit user lock is fixed. For ordinary creation, the agent may settle and
revise the source within the user's authority. If composition reveals a needed
semantic change, explicitly reopen that part of the source and carry the
change through the artifact; ask only when it exceeds the mandate or alters
user-locked meaning. Visual variants consume the same semantic source. Narrative
alternatives are content exploration and must be identified as such.

Keep internal proof limits, work status, publication conditions and guardrails
about what not to imply backstage. A guardrail is kept by what the slides leave
out, never by stating its negation to the audience. Include limitations the
audience needs in their language, attached to the claim they qualify; a short
marker may repeat where an item can travel alone, such as a screenshot, but its
explanation is given once. A proof label, template slug or local path is not
slide copy.

## Compose for the real material

Take the look from the subject before any catalog system. When the deck
already has a look, the user names a system or the audience requires its house
template, keep that look unless a concrete conflict needs discussion. Of the
steps below, only step 4 then applies: build the hardest slide in that look
first, to test it.

1. Note the subject's own world: the occasion and the room, screen or printed
   page the deck serves; the objects, documents and instruments its people
   handle; their vocabulary and units; the form their evidence already takes;
   and its rhythm (what repeats, what is dense, what stands alone).
2. State at least two directions that differ in kind (in type, structure or
   how the evidence is drawn, not two palettes of one layout), each as
   decisions traced to that world: the type and what each face is for; each
   color and its job; the grid and any recurring element the material needs;
   how each kind of evidence is drawn, in that world's forms but filled only
   with facts the source gives (a calendar claims dates); and how a light
   slide, such as a lone statement, a short list or the ask, is set. A form
   borrowed from that world must encode something on the slide; dressing
   slides as the subject's objects is decoration. "Modern" by itself is not a
   design decision, nor is "clean" or a genre name.
3. Compare each with a model's first answers, which come before looking at the
   subject and are each right somewhere: cream paper, a serif and tracked mono
   labels for an editorial long read; a black stage with one beam of color for
   a reveal in a dark room; neobrutalist outlines and hard shadows for material
   that is itself loud and poster-like; corporate navy, cyan and Arial for a
   required house template; equal numbered cards or 2×2 tiles for items that
   really are parallel and equal; a row of big numbers when the numbers alone
   are the point; a plain bar chart for one simple series. Name what in the
   subject put any of these in a direction, or return to step 1. Avoiding
   them does not make a direction either: the opposite of a first answer is
   still chosen without the subject.
4. Build the hardest content-bearing slide, usually evidence, a comparison, a
   diagram or a dense reading page rather than the cover, in each direction as
   a real contender. Author and render them as described below, after the
   runtime setup check, and keep the one the renders show serves this audience
   and evidence better; [visual acceptance](references/visual-acceptance.md)
   records what it was tested against.
5. Only then may [the catalog](templates/README.md) or `templates/index.json`
   speed the rest: use a system that already fits the direction and the hard
   slide, adapt one, or continue with a custom system
   ([template selection](references/template-selection.md)).

[Composition](references/composition.md) explains hierarchy, density, pacing
and visual judgment. Use [visual assets](references/visual-assets.md) when
imagery, screenshots, diagrams, charts or brand references carry the message.
Generate or retrieve assets only when they earn their place.

For HTML, read [deck-runtime.md](references/deck-runtime.md) before authoring.
The canonical `runtime/deck-stage.css` and `runtime/deck-stage.js` keep a
1920×1080 stage that scales uniformly, with keyboard and touch navigation.
Inline runtime and assets for a standalone file when practical; otherwise
deliver a self-contained folder with relative resources. Phone letterboxing is
not mobile-native reading layout.

For editable PowerPoint, read [native-pptx.md](references/native-pptx.md).
Build native slide objects with this package's producer, not slide images in a
PowerPoint container or an unpromised arbitrary HTML/CSS conversion. Carry the
same meaning source and visual direction into format-specific composition.
Revision changes that source and all three outputs; do not maintain competing
content briefs.

## Inspect, repair, deliver

Run the installed package's structural validator and renderer from the deck
folder for HTML, using the resolved package path in place of `<skill>`:

```bash
python3 <skill>/scripts/validate_deck.py deck.html
node <skill>/scripts/render_qa.mjs deck.html --out proof
```

Inspect every rendered slide, the intended reading size and navigation. Compare
the result with its semantic source. Repair clipping, illegible density,
misleading evidence, content drift or a visual system that obscures the message.
Mechanical QA supplies signals; it cannot make the visual judgment for you.
Read [rendered-qa.md](references/rendered-qa.md) to interpret its report and
[visual-acceptance.md](references/visual-acceptance.md) when recording acceptance.
Acceptance is the producing agent's inspection, not a required human approval.

Render reports bind exact deck/resources and screenshot bytes; visual review
binds the exact report digest. Changed source or evidence invalidates affected
proof. Keep these records outside the audience's slides. If inspection is
unavailable, identify the artifact as an unaccepted candidate rather than ready.

The native PowerPoint guide owns its separate structural/editability check,
render capture and visual review. Inspect the exported PPTX, not only the
authoring canvas. State the renderer used; a LibreOffice render is not an
inspection in Microsoft PowerPoint. Preserve editability when repairing fit.

Export the PDF companion for ordinary local delivery and every release using
[pdf-export.md](references/pdf-export.md). This export contains slide images:
text is not selectable or semantically accessible, and interactions become
static frames. Do not promise searchable, editable or accessible PDF from it.

Deliver usable links to HTML, PDF and editable PPTX, brief navigation guidance and material remaining
limitations. Keep proof detail proportionate to the request, with proof files
reachable. Do not equate local acceptance with installation, runtime selection
or hosted availability.

## Publish only when requested

Read [publishing.md](references/publishing.md) for the complete library procedure
and [release-bundle.md](references/release-bundle.md) for byte-bound admission.
Publishing uses a resolved Deck Studio source checkout; the installed skill and
a supplied release bundle are not deployable workspaces. New publication
requires an immutable schema v3 release admitted by the canonical Python core. Capture
both QA and PDF with `--delivery library` before recording acceptance: the
profile applies the gateway's actual MIME, CSP and nested bundle-path rules.
Local capture remains valid for local delivery but is not proof of library
fitness. Use relative modules or inline data, not JSON fetches or dependencies
outside the bundle. See the publishing guide for retry and promotion rules.

Share the canonical `/decks/<deck_id>/<release_id>/` viewer URL, not its raw
`deck.html` artifact. The hosted gateway adds a home icon to the existing
auto-hiding bottom slide-control pill: **Back to collection** (shortcut **B**),
or **Back to public decks** for a public-gallery entry. Slides keep the full
viewport. The refresh icon restarts at slide one (**R**); arrows and count
remain in the same pill. Do not add hosting navigation to authored slides or
alter accepted release bytes to obtain it; the gateway integrates it for
existing releases. Standalone HTML retains slide navigation but no collection
return control or **B** shortcut.

Obtain explicit authorization for the exact library and audience before a
provider mutation, public grant or key delivery. Mutate only the authorized
service and its Decks-owned configuration. The local deck may be complete while this step
awaits authorization. Never infer hosting permission from artifact creation.

## Runtime availability

Resolve this package from the host, or use its source directory. Run
`node <skill>/scripts/setup_runtime.mjs --check` before producing. Run
`--install` only when the result's `reason` is `runtime_missing` or
`runtime_outdated`; it downloads the locked packages and Chromium into this
package, and installs no global skills, starts no services and publishes
nothing. On `sandbox_refused`, stop for the host administrator; on any other
reason, stop for diagnosis. Use this package's scripts, not a presumed caller
dependency tree. Publication checkout discovery is separate.
