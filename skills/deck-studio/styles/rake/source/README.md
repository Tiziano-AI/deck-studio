# Drawing a room

Copy the package's `runtime/` folder beside [the deck](../deck.html) and open it in a browser. Keep `card.js` and `room.js` here beside it: the page runs them on load. No build, network or 3D tools. Both venues, the production, the people and the waiting lists are fictional.

## Start with a floor

Copy [the school lab](lab.html) in this directory. It needs only `card.js` and the local font. Change `blocks:[3,2]` to `[4,2]`: four rows now give 24 workstations, four with sinks. The notch follows the aisle. Recheck the framing and clearance.

- Call `plan({rows,blocks,spacing,aisle,margin,first,pitch,rise,crossAfter,gap})`. Give the number of items in each block, centre spacing, clear aisle and side margins. The first row is at `y=first`; each row adds `pitch` in depth and `rise` in height. After `crossAfter` rows, insert an extra `gap`. Use zero for no gap.
- `plan` returns the inputs plus `width`, `starts`, `lines` and `depth`. `starts` gives the blocks’ left edges. Width includes both side margins; depth stops half a pitch behind the last row. Add rear clearance for a wall or door yourself.
- Loop through `lines`, then each line’s `items`. Each item has zero-based row, block and position `r,b,j`, and coordinates `x,y,z` across, towards the back and up. Use one unit throughout (100 mm in the theatre). Draw one object per item and increment the count in that loop.
- Create a view with `card({width,height,scale,at:[left,top],yaw,tilt,ground,lamp})`. Sizes and the projected origin are in pixels, scale in pixels per unit, angles in degrees. The lamp pair gives its x and y offsets per unit of height. Set `ground` to the tabletop z.
- Use `box(x,y,z,w,d,h,colour)`, `cut(convexPoints,extrusionVector,colour)` and `rod(start,end,radius,colour,endRadius)`. Points are xyz triples; colours are numbers like `0xff431c`. Add a soft base shadow with `footprint(x,y,z,w,d,h)`.
- Keep the tops of overlapping boxes at different heights. A floor flush with its plinth stripes in shadow; end the plinth at z = −0.8 and the floor at 0, for example.
- Call `draw(img)` once per view. This paints the parts, never type. Use `project([x,y,z])` for SVG lines and keep their HTML labels outside the image.

## Adapt the theatre

In [room.js](room.js), change `hall`, the `held` and `removed` tests, then the platform, camera positions and section. The sample assumes three banks, with all remaining seats available after the move. Check the image elements’ `data-counts` against `count` and count the marks on the two plans.

In [the page](../deck.html), update the views, table groups and locators, `waiting` and `dates`. The table computes its totals; the prose, labels, accessible descriptions and slide titles do **not** rewrite themselves. Check those against the new plan. See the [style guide](../style.md) for what to leave out.
