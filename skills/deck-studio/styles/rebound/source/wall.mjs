// Static stage primitives. All dimensions below are CSS pixels on 1920 × 1080.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const css = `
@font-face { font-family: Strike; src: url("fonts/NotoSans_Condensed-Black.ttf"); font-weight: 900; }
@font-face { font-family: Read; src: url("fonts/Manrope-Bold.ttf"); font-weight: 700; }
:root {
  --stage-bg: #142877; --slide-fg: #fff; --slide-bg: #1638c5;
  --signal: #edff52; --foot: #0e237b;
  --face: 900 1em/.90 Strike, sans-serif; --copy: 700 40px/1.26 Read, sans-serif;
}
.slide { font: var(--copy); letter-spacing: -.024em; font-variant-numeric: tabular-nums; }
.slide.clay { --foot: #932407; }
.wall, .dust, .wall-right { position: absolute; inset: 0; }
.wall { background: linear-gradient(114deg, #224be0 0%, #173cce 52%, #0c279e 100%); }
.clay .wall, .wall-right { background: linear-gradient(112deg, #de4212, #ce310d 58%, #a4240b); }
.dust { background: url(images/paint.png) repeat; opacity: .8; }
.txt { position: absolute; margin: 0; white-space: nowrap; }
.bold { font: var(--face); letter-spacing: -.022em; }
.acid { color: var(--signal); }
.center { text-align: center; }
.right { text-align: right; }
.ink, .felt { position: absolute; display: block; }
.ink { inset: 0; }
.felt { max-width: none !important; max-height: none !important; }
.ledger {
  border-collapse: collapse; table-layout: fixed; position: absolute;
  left: 76px; top: 249px; width: 1768px; font-size: 41px; line-height: 1;
}
.ledger :is(th,td) { text-align: right; font-weight: 700; padding: 0; vertical-align: middle; }
.ledger th:first-child { text-align: left; }
.ledger thead th { font-size: 32px; height: 80px; border-bottom: 5px solid white; }
.ledger tbody tr { height: 89px; border-bottom: 2px solid #8199f5; }
.ledger tbody th { font: 900 51px/1 Strike, sans-serif; }
.ledger tfoot tr { border-top: 7px solid white; height: 109px; }
.ledger tfoot :is(th,td) { font: 900 59px/1 Strike, sans-serif; letter-spacing: -.014em; }
.ledger .when { text-align: center; }
.ledger .when svg { display: block; margin: auto; }
`;

export const signal = '#edff52';
export const n = value => Math.round(value * 100) / 100;
export const txt = (words,x,y,size,cls='',props='',tag='p') =>
  '<'+tag+' class="txt '+cls+'" style="left:'+n(x)+'px;top:'+n(y)+'px;font-size:'+size+'px;'+props+'">'+words+'</'+tag+'>\n';
export const big = (words,x,y,size,cls='',props='') => txt(words,x,y,size,'bold '+cls,props);
export const title = (words,x,y,size,props='') => txt(words,x,y,size,'bold',props,'h1');
export const middle = (words,x,y,size,cls='',width=190) =>
  txt(words,x-width/2,y,size,cls+' center','width:'+width+'px;');
export const end = (words,x,y,size,cls='',width=190) =>
  txt(words,x-width,y,size,cls+' right','width:'+width+'px;');
export const ink = (content,alt='') =>
  '<svg class="ink" '+ (alt?'role="img" aria-label="'+alt+'"':'aria-hidden="true"')+
  ' viewBox="0 0 1920 1080" width="1920" height="1080">'+content+'</svg>\n';
export const path = (d,width=4,color='#fff',dash='') =>
  '<path d="'+d+'" stroke="'+color+'" stroke-width="'+width+'" fill="none"'+
  (dash?' stroke-dasharray="'+dash+'"':'')+'/>';
export const datum = (y, start=0, stop=1920) => path('M'+start+' '+n(y)+'H'+stop,7,signal,'31 14');
export const floor = y => '<rect x="0" y="'+y+'" width="1920" height="'+(1080-y)+
  '" fill="var(--foot)"/>'+path('M0 '+(y+5)+'H1920',10);

// Diffuse flash spill on the paint behind the specimen. Never shade the lettering.
export function shadow(id,x,y,diameter) {
  const radius=diameter*.612;
  return '<defs><radialGradient id="'+id+'">'+
    '<stop offset=".58" stop-color="#541409" stop-opacity=".48"/>'+
    '<stop offset=".79" stop-color="#541409" stop-opacity=".33"/>'+
    '<stop offset=".93" stop-color="#541409" stop-opacity=".045"/>'+
    '<stop offset="1" stop-color="#541409" stop-opacity="0"/></radialGradient></defs>'+
    '<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(radius)+'" fill="url(#'+id+')"/>';
}

export function ruler(Y,lo,hi,sub=5,step=1,x=1920) {
  let short='',long='',half='';
  for(let i=lo*sub; i<=hi*sub; i++) {
    const y=n(Y(i*step/sub));
    if(y<0 || y>1080) continue;
    const move='M'+x+' '+y+'h-';
    if(i%sub===0) long+=move+'83';
    else if(i*2%sub===0) half+=move+'49';
    else short+=move+'25';
  }
  return path(long,5)+path(short,2.8)+(half?path(half,3.8):'');
}

// The nominal diameter excludes the flyaway hairs; a ball reads from its underside.
export function ball(name,x,base,diameter,alt='',squash=1,bleed=false) {
  const w=diameter/.94/Math.sqrt(squash), h=diameter/.94*squash;
  return '<img class="felt" '+(bleed?'data-bleed ':'')+'src="images/'+name+'.webp" alt="'+alt+
    '" style="left:'+n(x-w/2)+'px;top:'+n(base-h*.97)+'px;width:'+n(w)+'px;height:'+n(h)+'px">\n';
}

export function page(name,field,content,notes,split=0) {
  const half = split?'<div class="wall-right" style="left:'+split+'px"></div>':'';
  return '<section class="slide '+field+'" data-title="'+name+'">\n<div class="wall"></div>'+half+
    '<div class="dust"></div>\n'+content+'<aside class="notes" hidden>'+notes+'</aside>\n</section>\n';
}

export function save(pages) {
  // The viewing distance you wrote on the page's <body> stays there.
  const before = existsSync('deck.html') ? readFileSync('deck.html', 'utf8') : '';
  const distance = before.match(/<body[^>]*?(\sdata-viewing-distance=(?:"[^"]*"|[^\s">]+))/)?.[1] ?? '';
  writeFileSync('deck.html', `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Repop · The price of a bounce</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="runtime/deck-stage.css">
<style>${css}</style>
</head>
<body data-web-slides-studio${distance}>
<div class="deck-viewport"><main class="deck-stage" aria-live="polite">
${pages.join('\n').replace('class="slide ', 'class="slide active ')}
</main></div>
<script src="runtime/deck-stage.js"></script>
</body>
</html>
`);
}
