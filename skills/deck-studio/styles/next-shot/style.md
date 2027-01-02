# Next shot

A choice is a snooker shot: what counts is where it leaves you for the next one. The white is us, and the slide shows where it stops and what we can see from there.

**Wonderful for** choosing between options when the second step matters: which customer first, which hire, which market, build or buy, what to stop. Also for sequences and for saying no to something easy.
**Wrong for** choices with no consequence later, comparing five things at once on a table, bad news about people, and reports without a decision.

## The cast (never change it inside a deck)
- **White**: us. In the chart and on the cover too. Its last position is solid, its past is faint.
- **Red**: what we can do now. **Black** (or another colour): what we want next. **Brown**: what gets in the way.
- Every ball that matters has its name beside it, because red, green and brown look alike to about one man in twelve. Two balls without a name are fine; five names are too many.
- The game is real. Red is 1, yellow 2, green 3, brown 4, blue 5, pink 6, black 7. A red comes first, then a colour. After a red any colour may be played, so don't write "snookered": write "behind the brown".

## One shot, one slide
The trail replaces lines and arrows: the same ball pictured at equal moments, crowding together as it slows. The only line is the thin sight line from where the white stops. It ends at whatever is in the way, or runs through the next ball to the pocket. For the other option use the next slide with the same table, never two shots on one.

**With Python:** type positions in `source/shots.json`, then run `python3 shot.py shots.json ../deck.html` in `source/`. It refuses a shot that can't be played and says why. It fills the space between `<!-- shot:easy -->` and `<!-- /shot -->`.
**By hand**, in millimetres from the top left cushion corner (screen x = 71 + x, y = 88 + y; a ball picture is 120 px square, centred on the ball, which is 52.5 across):
1. Aim point of the pocket: (12.5, 12.5) at the left, (1765.5, 12.5) at the right. `u` = direction from ball to aim point, length 1.
2. The white strikes at `ghost = ball - 52.5 u`. `a` = direction from white to ghost. `c = a·u`; below 0.26 the cut is too thin.
3. The white leaves along `d = a - c u`, made length 1. That's a right angle to the red's path.
4. Its centre turns at x = 26.25, x = 1751.75 or y = 26.25: flip that part of `d`. Stop it where you like.
5. A ball blocks a path when its centre is less than 52.5 from it. The brown really hides the black only if it does so for the lines to both edges.
Trail: 9 to 20 whites, opacity .30 to .62, gaps shrinking to nothing at the stop; reds at .75. Put the white's rest far from the headline.

## Type, colour, space
- Besley only. Headlines: italic 900, tracking -.022em, line height .98, 80 to 156 px, a full sentence somebody would say. Text: roman 600 from 32 px, labels from 28. Numbers that matter: 850 or 900.
- Ivory `#f6f0df` on cloth, board or the dark room. Ink `#06202c` on chalk. Brass `#e2bd72` only for scales and column heads on the board. No other accent.
- No boxes, cards, footers or kickers. The cloth is the space; leave a third of it empty.
- Wood and pockets only where a shot is played. Everything else stands on bare cloth, the board or chalk.

## The slides without a table
- **Board** (a table to study): real `<table>`, 96 px rows, a groove between rows. Numbers to compare sit on ivory drums, the decisive column bright and the other worn. The chosen row gets one strip of green cloth behind it, one shape. Brass pointers slide to scale: x = 1590 + 0.5 px per €1k here. Up to seven columns and six rows; then split.
- **Roll-out** (a plain chart): zero is the baulk line at x = 600; each white stops at 600 + value × scale, measured to its middle. Sort within groups, write each group's total. Up to nine rows. Negative values roll left, and then the names go to the right.
- **Chalk** (reading): two questions as headings, 33 px text up to 890 wide. The hollow holds one sentence of up to nine words, or nothing.

## Pictures and what else they can say
`white` a beginning, somebody waiting; `hidden` something in the way; `open` the way is clear; `table`, `cloth`, `chalk` are grounds; `ball-*.png` are all eight colours. None contains a word or number. You need no 3D: every new shot, chart and board comes from these. If `hidden` or `open` don't fit your shot, draw the moment from above on `cloth`, closer (`"scale": 1.6` inside `"view"` in `shots.json`, or multiply every number of the recipe by 1.6), or leave the picture out.

## Slides you'll need that aren't here
- **A year's plan**: one table, balls in the order they'll be played, a number set beside each. No trails.
- **One big number**: a drum 500 px wide on the board, one line under it.
- **A quotation or a pause**: bare cloth, one ball at 210 px, the words beside it.
- **Being stuck**: the white touching a ball, close up, no trail, no sight line.
- **People or a photograph**: full frame, on the dark side of the room. Don't put it on the cloth.
- **School**: easy red "Cut library hours", brown "Exam results", black "A sixth form". **Bank**: "Buy the small lender", "The regulator", "The merger". **Hospital**: "A second scanner", "Nobody to read the scans", "Same-day results". If you can't name the brown, you don't have this kind of decision.

## What ruins it
Balls as bullets. Cues, triangles, bow ties, brand names, pub lettering. A path that bends before the cushion. Two trails on one slide. Words baked into a picture. A pun in every headline: one or two snooker words per slide, and everybody must understand the sentence without knowing the game.
