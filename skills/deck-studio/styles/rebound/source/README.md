# Repop example

Repop, Larch Tennis Club, the tests and the prices are invented. The sample is a launch for players at the club desk. No photograph, stock artwork, external service or scene file is used.

The deck runs as supplied. To rebuild **from the style folder**:

1. `node source/launch.mjs` writes static `deck.html` using `wall.mjs` and the existing images. Edit the cases in `launch.mjs`; recheck the prose, labels, notes and fit after changes. There is no build step in the viewer.
2. Only to remake the pictures: `nice -n 10 node source/felt.mjs` uses Node 24+ and the local `cwebp` command. It writes one PNG paint tile and eight transparent WebPs directly into `images/`. Reuse the delivered tile for a different product.

The felt painter computes a spherical seam and bent fibres. It varies the roll, light, age and grain and encodes each pose separately. The two large views show a test specimen and a worn ball, not before/after photos. The fonts carry their OFL texts in `fonts/`; the runtime notice travels in `runtime/`.

On slide 3, x is elapsed time, not lateral travel. Each 20 ms exposure samples an idealised vertical drop with g = 981 cm/s², release height 254 cm and first peak 119 cm. The ITF tests new balls from that height and expects most types to bounce 135 to 147 cm, so keep any invented reading at or below that. At t = 0 the underside meets the floor; the squash is illustrative. For t < 0 the height is 254 − g(√(508/g) + t)²/2; for t > 0 it is √(238g)t − gt²/2, in seconds and centimetres. The 6.7 cm body excludes stray fibres. Each pose has a 0.94 body-to-image ratio.

Check the two boundaries separately: a bounce of exactly 120 cm earns €0.50; a bag ready exactly at 18:00 is on time. Bag D has six qualifying balls but arrived seven minutes late. Across six bags, 28 of 40 made the line. Waiving D and F takes €4.50 off €14.00.
