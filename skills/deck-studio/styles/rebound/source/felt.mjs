// CPU illustration for the Repop example. No scale, labels or quantities here.
// The nap and the curved seam are computed; nothing is photographed.
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const { sin, cos, abs, atan2, hypot, sqrt, min, max, floor, PI } = Math;
const unit = x => max(0, min(1, x));
const byte = x => max(0, min(255, Math.round(x)));
let seed = 0;
function random() {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}
const jitter = a => (random() - random()) * a;

// Feed the alpha image directly to cwebp; leave no intermediate file.
function save(name, size, rgba, quality) {
  function uint(x) { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b; }
  function chunk(kind, data) {
    const b = Buffer.concat([Buffer.from(kind), data]);
    return Buffer.concat([uint(data.length), b, uint(crc32(b))]);
  }
  const stride = 4 * size, rows = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) rows.set(rgba.subarray(y*stride, (y+1)*stride), y*(stride+1)+1);
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint(size), uint(size), Buffer.from([8,6,0,0,0])])),
    chunk('IDAT', deflateSync(rows,{level:1})), chunk('IEND', Buffer.alloc(0))
  ]);
  const path = 'images/' + name;
  if (!quality) return writeFileSync(path + '.png', png);
  const result = spawnSync('cwebp', ['-quiet', '-q', String(quality), '-m', '5',
    '-alpha_q','91','-o',path+'.webp','--','-'], {input: png, timeout: 20000});
  if (result.status !== 0) throw result.error || Error(result.stderr.toString());
}

function stipple() {
  seed = 57531;
  const w = 194, raw = Buffer.alloc(w*w*4);
  for (let i=0; i<raw.length; i+=4) {
    const n = jitter(1);
    raw[i] = raw[i+1] = raw[i+2] = n>0 ? 255 : 0;
    raw[i+3] = 3 * Math.round(abs(n)*12);
  }
  save('paint', w, raw);
}

// Smooth and fine pilling. A drifting patch of ground-in clay on the old ball.
function reliefTable() {
  const grid = Float32Array.from({length:65536}, () => random() - 0.5);
  const sample = (a,b) => grid[(a&255) + ((b&255)<<8)];
  return (x,y) => {
    const i=floor(x), j=floor(y), u=x-i, v=y-j;
    return (1-v)*((1-u)*sample(i,j)+u*sample(i+1,j))+
      v*((1-u)*sample(i,j+1)+u*sample(i+1,j+1));
  };
}

function felt(name, size, roll, lean, pitch, key, age, seedValue, quality) {
  console.log('CPU · ' + name);
  seed = seedValue;
  const R=size*.47, pixels=Buffer.alloc(size*size*4), noise=reliefTable();
  const a=cos(roll), b=sin(roll), c=cos(lean), d=sin(lean), e=cos(pitch), f=sin(pitch);

  function colour(x,y,z,tuft,edge) {
    // Signed seam distance on the sphere, with a lightly wandering cut.
    const u=a*x-b*y, v=b*x+a*y, w=d*u+c*z;
    const X=c*u-d*z, Y=v*e-w*f, Z=v*f+w*e;
    const t=2.78, q=t*(X*X-Y*Y);
    const gap=abs((Z-q)/sqrt(max(.02,1+4*t*t*(X*X+Y*Y)-(Z-2*q)**2)) +
      .003*noise(73*X,83*Y) + .002*noise(200*X,200*Y));
    if (tuft && gap<.044 && random()>.029) return;
    const channel=unit((.055-gap)*200);
    const lip=unit((.016-abs(gap-.05))/.016);
    const keyLight=max(0,-x*sin(key)*.93-y*cos(key)*.93+z*.37);
    const fill=unit(.018+.21*z+.92*keyLight+.065*max(y,0));
    const rim=(1-z)**3;
    const bounce=unit((y-.42)*1.8)**2;
    const brushed=.38*noise(x*32,y*32)+.28*noise(x*71,y*71)+.24*noise(x*147,y*147);
    const wear=age*unit(1.75*noise(2.6*x+7,2.4*y)+noise(x*9,y*9)+
      .66*noise(x*21,y*21)+1.9*brushed+jitter(.24)-.14);
    let k=1+brushed*.32+jitter(tuft?.41:channel?.065:.18)+.15*rim;
    k*=1-.11*lip-.09*unit((.074-gap)*60)+.04*channel;
    if (tuft) k+=edge?.38:.038;
    const white=100+174*fill+24*rim;
    const r=27+229*fill**1.49+86*bounce+26*rim;
    const g=56+211*fill**.86+44*bounce;
    const bl=3+27*fill**1.9+39*bounce+19*rim;
    return [r,g,bl].map((n,i)=>{
      const base = n*(1-channel)+(white+[1,0,-12][i])*channel;
      const clay = [156,68,31][i]*(.54+.68*fill);
      return (base*(1-wear)+wear*clay)*k;
    });
  }

  function dab(x,y,col,opacity) {
    if (x<0 || y<0 || x>=size || y>=size) return;
    const p=(y*size+x)*4, under=pixels[p+3]/255*(1-opacity), alpha=opacity+under;
    if (!alpha) return;
    for(let i=0;i<3;i++) pixels[p+i]=byte((pixels[p+i]*under+col[i]*opacity)/alpha);
    pixels[p+3]=byte(255*alpha);
  }
  for(let j=0;j<size;j++) for(let i=0;i<size;i++) {
    const x=(i+.5-size/2)/R, y=(j+.5-size/2)/R, zz=1-x*x-y*y;
    if (zz>=0) dab(i,j,colour(x,y,sqrt(zz),false,false),1);
  }

  // Lay bent fibres over the solid; reserve the longer flyaways for the silhouette.
  function thread(edge) {
    const ang=random()*2*PI, z=edge?random()*.2:random(), r=sqrt(1-z*z);
    const x=r*cos(ang), y=r*sin(ang), col=colour(x,y,z,true,edge);
    if (!col) return;
    const len=R*(edge?.004+.038*random()**3:.002+.032*random()**2)*(1+age*.48);
    const dir=ang+sin(28*x+13*y)*1.8+jitter(2.3);
    const ax=len*(x*(1-z)*.85+cos(dir)*.79), ay=len*(y*(1-z)*.85+sin(dir)*.79);
    const length=Math.ceil(hypot(ax,ay)*1.4)+1, curve=jitter(.24), opacity=.26+random()*.62;
    for(let i=0;i<length;i++){
      const t=i/length, h=curve*t*(1-t)*4, alpha=opacity*(1-.66*t);
      const sx=size/2+x*R+ax*t-h*ay, sy=size/2+y*R+ay*t+h*ax;
      const ix=floor(sx), iy=floor(sy), fx=sx-ix, fy=sy-iy;
      dab(ix,iy,col,alpha*(1-fx)*(1-fy)); dab(ix+1,iy,col,alpha*fx*(1-fy));
      dab(ix,iy+1,col,alpha*(1-fx)*fy); dab(ix+1,iy+1,col,alpha*fx*fy);
    }
  }
  for(let n=0;n<size*15;n++) thread(true);
  for(let n=0;n<size*size*.61;n++) thread(false);
  save(name,size,pixels,quality);
}

stipple();
felt('short',764,-.60,.19,-.25,.84,.08,39153,86);
felt('old',1176,.42,-.45,.38,.99,1,8821,79);
for(let n=0;n<6;n++) {
  felt('flash-'+n,220,-.86+.372*n,.31,-.42,.84-.066*n,.12,419+n,85);
}
