# Breath

**The idea.** A speech, set the way it will be said: heavy letters are loud, wide letters are slow, and the empty space between two lines is the time nobody speaks. Nothing else is on the slide, so every choice is heard.

**Wonderful for** a speech somebody really gives: a plea, a farewell, testimony, a vote, a hard result told straight, a lesson that waits for its answer. **Wrong for** a document sent round to be read alone, product screens, photographs, slides with more than about forty words (a table or two short paragraphs excepted), and sentences nobody would say aloud.

## The five voices
Each is a finished font file. Choose by the question, not by the look. "Fits" is characters in one line at 184px between the margins; at another size, fits × 184 ÷ size.

| Class | Sounds | Give it to | Fits | Not below |
|---|---|---|---|---|
| `say` | normal | everything, until one of the others has a reason | 26 | 40px, on ice 48px |
| `hurry` | normal, quick | what they know already: circumstances, lists, labels | 30 | 40px, on ice 48px |
| `land` | loud, slow | what they should repeat in the corridor | 13 | 54px |
| `whisper` | quiet, slow | what is hard to say, or changes everything | 18 | 130px |
| `shout` | loud, quick | what you would call across a street | 21 | 90px |

**How much.** One `land` a slide; a second only for the same words coming back, or the row of evidence they are about. One `whisper` a slide, on its own line, never the smallest thing there. One `shout` in a whole deck. (Once, you can sound out the same three words in four voices.) No bold, italic, capitals, tracking or in-between weights: the spacing is inside the fonts, wide enough that heavy letters don't weld.

## Silence
- One second is 80px, down or across: `<span class="hush" style="--s:6"> </span>` (keep the space in it, or a screen reader joins the words). Across, the line gets class `across` and each side its own `<span>`: in PowerPoint they are two boxes you can drag apart. Down, it runs from the baseline to the next capital; the line box is exactly the capital (`line-height:.711`), so the number is true.
- A comma is an ordinary line gap (62px at 184px). Two seconds is a pause, four makes people look up, six is as long as most rooms bear. One long silence a slide.
- Never put anything in a silence: no number, logo or arrow. Space above the first line is the wait before you begin; space after the last word is only the end.
- A silence can be any wait: set another `--second` on that slide and say in words what it is. Forty-seven minutes at 10px each are 470px.

## Two colours, two sides
Oxblood `#4a0d1d` is the room, ice `#cfe6f4` is the voice (12:1). When somebody else speaks (a machine, a letter, the other side, the class), the two change places: class `other`, running off the edge of the slide. The pale ground always means another speaker and starts at the moment they cut in. A house colour may replace the pair if it is one very dark and one very pale colour, 11:1 or more. Never a third.

## From a paragraph to a score
1. **Rewrite it to be said.** Short main clauses, "you" and "I", numbers as words unless they are compared. Read it aloud, or count: about 2.5 words a second.
2. **Break the line where you breathe.** One breath, one line. It must fit; if it doesn't, it is two breaths.
3. **Mark one silence:** before the thing they don't expect. Write down its seconds.
4. **Everything is `say`.** Then ask in this order: what would they repeat? `land`. What is hardest to say? `whisper`. What do they know already? `hurry`. If a question has no answer, leave that voice out.
5. **Look at it at a quarter of the size, washed out** (`source/weak.sh`). If the whisper goes, make it larger, not heavier.

**Before:** "Patients with minor injuries wait an average of forty-seven minutes at night for a triage nurse, compared with twelve minutes at noon. This is because only one nurse is on duty. We therefore propose a second."
**After,** two slides (set in `source/more-slides.html`):
`hurry` At noon you wait twelve minutes. / `say` At night you wait / *47 minutes, 470px* / `land` forty-seven.
*5 seconds* / `whisper` There is one nurse. / *4 seconds* / `land` Give us two.

## Setting it
Copy the styles of `deck.html` down to the comment `/* 2 */`; what follows belongs to single slides. Margins 90 and 74px. One size for all spoken lines of a slide, 168 to 240px; only a lead-in, a caption or evidence is smaller. Put `stem` on a large line that opens with an upright (B, H, I, M, n…): it brings the letter to the margin. Reading text is 60px or more, a line per breath, `line-height` 78px. In PowerPoint each voice is its own font in the list; don't press Bold.

## Evidence
- **Waits and delays:** the gap is the bar. Every row starts at one zero, 80px a second, and the pale ground begins at the limit.
- **Amounts:** a held note, a bar in the voice colour. Length is the value at one scale; all are 8px thick but the one you talk about, which is as tall as a capital (`source/more-slides.html`).
- **Tables:** numbers right-aligned in `say`. One row is spoken in `land` at two and a half times the size, with air around it. Column one may be another speaker.

## Slides that aren't here
**One number:** `land` at 760px, a `whisper` beneath. **Steps or a timeline:** a line a step, the wait between them as silence, to scale. **A list:** `hurry`, a line each, only the last one lands. **Before and after:** two slides with the same first line in the same place. **A photograph:** give it a slide of its own, with no words. A **school** asks, waits five seconds, and the class answers on ice. A **bank** says seven branches in `hurry` and lands the eighth. A **hospital** shows the wait as the wait.

## What ruins it
Changing voice inside a line for rhythm; only the last words may land. A whisper as small print. Loud on everything, which is loud on nothing. Emptiness that measures nothing. Decoration, icons, rules, page furniture. A machine or an office that speaks with feeling: keep it in `say`. Making a speaker's stammer, accent or tears into an effect; measure the silence and leave it alone.
