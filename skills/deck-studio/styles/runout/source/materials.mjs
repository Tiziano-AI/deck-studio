// Run from the deck folder. These are blank surfaces, never track data.
// Sample the radius across the light, not a series of concentric SVG outlines.
import {spawnSync} from "node:child_process";

let seed = 9842;
const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
const {sin, cos, atan2, sqrt, abs, max, floor} = Math;
const streak = Array.from({length: 10000}, () => rand() - .5);

function silver(r, a) {
  const peak = (at, power) => max(0, cos(2 * (a - at))) ** power;
  const light = 25*peak(-.48+.001*r, 2) + 90*peak(.98, 18) + 62*peak(-.85, 32);
  const gleam = max(0, light + 13*sin(4*a+2)+5*cos(16*a)+4*sin(20*a));
  const d = r;
  const grain = streak[floor(d)];
  const fine = .5+.5*sin(d*3.3+2*a+sin(d*.052)+grain*.5);
  const drift = .5+.5*cos(d*1.58-a+.6*cos(24*a+d*.12)+rand()*.23);
  let relief = .51+.34*fine+.45*drift+.33*grain+.19*streak[floor(2*d)];
  if (r < 289) return 12;
  if (r < 300 || r > 846) relief = abs(r-296)<1 || abs(r-851)<1 ? 1 : .24;
  if (r>856) relief = abs(r-861)<1.3 ? 1.94 : .12;
  return 6+(15+gleam)*relief + (rand()-.5)*6;
}

// Grayscale keeps the engraved highlights sharp at a modest file size.
function surface(name, w, h, cx, cy, quality) {
  const pixels = new Uint8ClampedArray(w*h);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const u=x+.5-cx, v=y+.5-cy, r=sqrt(u*u+v*v);
    pixels[w*y+x] = r>865 ? 8 : silver(r,atan2(v,u));
  }
  const encoder=spawnSync("python3",["-B","-c",
    `from PIL import Image
import sys
Image.frombytes('L',(${w},${h}),sys.stdin.buffer.read()).save('images/${name}.jpg',quality=${quality},optimize=True)`],
    {input:pixels});
  if(encoder.status!==0) throw new Error(String(encoder.stderr));
}
surface("wax",1730,1730,865,865,91);
