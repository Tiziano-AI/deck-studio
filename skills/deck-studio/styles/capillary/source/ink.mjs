// Run with Node and ImageMagick. All colour is generated from optical density.
// No text, numbers, scale, or sample height is present in any of these pieces.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const { exp, abs, sin, cos, hypot, atan2, floor, round, max, min } = Math;

const root = fileURLToPath(new URL('../images/', import.meta.url));
let seed = 4983;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

const field = Float32Array.from({ length: 512 ** 2 }, () => random() - .5);
const get = (x, y) => field[(x & 511) + (y & 511) * 512];
function n(x, y, period) {
  x /= period; y /= period;
  const i = floor(x), j = floor(y), a = x-i, b = y-j;
  return (1-b) * ((1-a)*get(i,j) + a*get(i+1,j)) +
             b * ((1-a)*get(i,j+1) + a*get(i+1,j+1));
}

function plate(name, w, h, draw, quality = 88) {
  const rgba = Buffer.alloc(w*h*4);
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const pixel = draw(x-w/2, y-h/2);
    if (pixel) for (let k=0; k<4; k++)
      rgba[4*(y*w+x)+k] = min(255, max(0, round(pixel[k])));
  }
  execFileSync('magick', ['-limit','thread','1','-size',w+'x'+h,'-depth','8',
    'rgba:-','-strip','-quality',String(quality),root+name], { input:rgba });
}

// Individual short fibres cross the sheet in random directions.
function fibres(size) {
  const m = new Float32Array(size*size);
  for (let i=0; i<size*size*.12; i++) {
    const startX=random()*size, startY=random()*size, a=random()*Math.PI;
    const length=3+random()*11, value=random()-.47;
    for (let j=0; j<length; j++) {
      const x=startX+j*cos(a), y=startY+j*sin(a), u=x-floor(x), v=y-floor(y);
      for (let dx=0; dx<=1; dx++) for (let dy=0; dy<=1; dy++)
        m[((floor(y)+dy+size)%size)*size+(floor(x)+dx+size)%size] +=
          (dx ? u : 1-u)*(dy ? v : 1-v)*value;
    }
  }
  return (x,y) => m[((y+size)%size)*size+(x+size)%size];
}

const fibre = fibres(512);
plate('cotton.jpg',512,512,(x,y) => {
  const a=16*fibre(x,y)+11*(random()-.5)+9*n(x,y,2)+9*n(x,y,4)+7*n(x,y,16);
  return [244+a,246+a,240+a,255];
}, 94);

// Beer-like absorption through four different dyes. The light edge keeps
// the substrate underneath visible; the saturated core shifts in hue.
const dyes = {
  yellow: [.016,.39,5.4], pink: [.038,5.3,1.42],
  blue: [6.8,1.5,.15], violet: [1.73,4.7,1.24], black: [3.7,3.8,3.65]
};
function stain(dye, wet, fibreLight) {
  if (wet < .009) return;
  const a = min(1,1-exp(-wet*6.8));
  const hue = dyes[dye].map(k => 246*(exp(-k*wet)-1+a)/a+fibreLight);
  return [...hue, round(31*a)*(255/31)];
}

// An independent fleck, centred on the registration point. Upper edge
// dammed by evaporation, bottom tapers back towards the start.
function fleck(dye, variant = '') {
  const salt = floor(4000*random());
  plate(dye+variant+'.webp',364,238,(x,y) => {
    const u=x/98, X=x+salt;
    const f=fibre(X,y);
    const p=5*n(X,y,3)+9*n(X,y,9)+17*n(X,y,23)+19*n(X,y,63)+3*f;
    const v=(y+p-.00145*x*x)/47;
    const d=hypot(u,v)+p*.007+n(X,y,41)*.12;
    const wet=.79*exp(-d*d*1.65)+.39*exp(-abs(d-.83)*9)+.23*exp(-d*d*.68)
              + (v>0 ? .28*exp(-u*u*4-v*.92) : 0);
    const twill = n(X,y,17)*.13+n(X,y,4)*.06+n(X,y,57)*.21;
    const edge = min(1,(179-abs(x))*.022,(116-abs(y))*.021,
      (1-hypot(x/182,y/121)+twill)*4);
    return stain(dye,wet*edge*(.96+.44*n(X,y,25)+.3*n(X,y,4)+.44*f+.5*(random()-.5)),
      86*f+34*(random()-.5));
  },dye === 'black' ? 77 : variant ? 82 : 89);
}

for (const dye of Object.keys(dyes)) fleck(dye);

// Radial wick study. Every colour is a separate transparent impression.
// All layers share a wavering perimeter and short, radial rivulets.
for (const [dye,radius,breadth] of [
  ['yellow',419,51], ['pink',324,57], ['blue',224,69], ['violet',128,47], ['black',31,43]
]) {
  const size = min(1080,2*(radius+128));
  plate('tide-'+dye+'.webp',size,size,(x,y) => {
    const r=hypot(x,y);
    if (abs(r-radius)>123) return;
    const a=atan2(y,x), f=fibre(x,y);
    const flow = n(360*cos(a),360*sin(a),124)*61 + n(x,y,75)*36
      + n(x,y,24)*17+n(x,y,8)*10+n(x,y,3)*5 + f*4;
    const arm = n(305*cos(a),305*sin(a),9)*23 + n(370*cos(a),370*sin(a),2)*13;
    const s = r - radius + min(1,r/100)*(flow + arm + 8*sin(a*3));
    const q=s/breadth;
    const body = .76*exp(-q*q*2.7)+.33*exp(-abs(q-.45)*11)+.16*exp(-abs(q+.64)*7);
    const track = q < 0 ? .37*exp(1.63*q) : .24*exp(-3.1*q);
    const tooth = .87+.42*n(x,y,29)+.32*n(x,y,3)+.26*f+.34*(random()-.5);
    const edge = min(1,(122-abs(r-radius))*.034);
    return stain(dye, (body+track)*tooth*edge, 43*f+10*(random()-.5));
  },79);
}

// Alternate wicking patterns, sized identically to the first set.
for (const dye of ['pink','blue']) fleck(dye, '-alt');
