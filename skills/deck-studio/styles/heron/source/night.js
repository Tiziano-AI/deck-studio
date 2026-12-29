function moon(x,y,u) {
  pool(x,y,u*2.7,'#ffec9538')
  dot(x,y,u,down(y-u,y+u,'#fffada','#ffda86'))
  for(let i=0;i<1300;i++){
    let t=r(6.28),d=Math.sqrt(r())*(u-2)
    oval(x+d*Math.cos(t),y+d*Math.sin(t),r(2),r(1.7),'#bd664c1f')
  }
}
function cloud(x,y,w,c) {
  for(let i=0;i<100;i++){
    let j=r(w),h=Math.sin(Math.PI*j/w)
    oval(x+j,y-r(w*.085)*h,r(w*.16),r(12)*h,c,-.044)
  }
}
function aerial(x,y,z) {
  local(x,y,z,()=>{
    line(0,0,0,-94,navy,4)
    for(let i=0;i<5;i++)line(-40+15*i,-107+8*i,-8+15*i,-126+8*i,navy,3)
    line(-31,-118,51,-74,navy,5);pen('M0 -47L-27 -80L-43 -72M0 -43L46 -66',navy,3)
  })
}
function row(y,c,lit) {
  let x=-21
  while(x<1920) {
    const w=30+r(128),Y=y+r(139)-80
    box(x,Y,w+2,772-Y,c)
    box(x+9,Y-r(36),16+r(29),38,c)
    if(r()<.6)path('M'+x+' '+Y+'l'+w/2+' -38l'+w/2+' 38Z',c)
    if(lit)for(let k=x+11;k<x+w-12;k+=17)
      for(let j=Y+15;j<768;j+=26)if(r()<.38) {
        box(k,j,7+r(3),11,lit)
        if(r()<.36)pool(k+5,j+7,20,'#ffc45062')
      }
    x+=w
  }
}
function lamp(x,y,z) {
  local(x,y,z,()=>{
    const iron='#13182c'
    line(0,-8,0,-253,iron,9)
    box(-9,-85,18,85,iron,3);box(-13,-16,26,16,iron,3)
    pen('M-34 -241Q0 -241 0 -214Q2 -242 34 -241',iron,5)
    pool(0,-297,129,'#ffb85b96');pool(0,-297,68,'#ff9933b5')
    path('M-27 -333H28L20 -261H-20Z','#ffde79')
    dot(0,-302,19,'#fff9c4')
    path('M-36 -332L-12 -353H12L36 -332Z',iron)
    pen('M-26 -331L-18 -261H18L26 -331M-10 -331L-7 -261M10 -331L7 -261',iron,4)
    dot(0,-355,7,iron);box(-13,-261,26,11,iron)
  })
}
// Massed leaves with the tips drawn separately against the light.
function branch(x,y,turn,z,c) {
  local(x,y,z,()=>{
    a.rotate(turn)
    path('M-78 20Q-21 -146 -17 -286L-12 -419L14 -275Q-25 -168 -8 16Z',c)
    for(let i=0;i<17;i++){
      let up=-r(344)-55,j=i%2?1:-1,X=j*(r(197)+68),Y=up-r(183)
      pen('M-8 '+up+' Q'+(X/2)+' '+(up-66)+' '+X+' '+Y,c,r(8)+3)
      for(let k=0;k<11;k++){
        let xx=X+(r(2)-1)*84,yy=Y+(r(2)-1)*56
        line(X,Y,xx,yy,c,3);oval(xx,yy,r(23)+7,r(28)+7,c)
        for(let l=0;l<4;l++)leaf(xx+r(61)-31,yy+r(78)-39,r(6.28),r(.92)+.24,c)
      }
    }
  })
}
page(1920,1080,171)
box(0,0,1920,1080,down(0,730,'#101735','#233974','#5d6eaa','#f58e74'))
stars(1920,575,416)
moon(1550,226,112)
cloud(1118,380,743,'#d9badd19');cloud(0,421,907,'#f2d1bd12')
cloud(443,504,594,'#ffa58924');cloud(1251,335,526,'#ffedcd1c')
row(561,'#4c4a78','#ffbd7280')
row(640,'#282e56','#ffc066')
for(let i=0;i<8;i++)aerial(r(1920),650,r(.6)+.4)
branch(52,798,.16,1.1,'#20264d')
branch(43,810,.34,.83,'#141936')
branch(1901,764,-.13,.77,'#242549')
box(0,742,1920,338,down(747,1080,'#ff8768','#495388','#222855','#161d3f'))
for(let i=0;i<2800;i++) {
  let x=r(1920),y=756+r(326)
  box(x,y,5+r(84),1+r(4),i%2?'#808bc143':'#0a1e4438')
  if(Math.abs(x-1517)<57+(y-753)*.33 && r()<.57)box(x,y,r(84),2+r(6),'#ffb056a6')
}
// Bridge in profile, with the longer lights breaking up under each arch.
for(let u=-48;u<1920;u+=509){
  local(u,805,1,()=>{
    path('M0 281V0H510V280H480Q481 87 259 87Q27 87 27 281Z','#151936')
    pen('M27 278Q27 78 258 78Q487 78 485 278','#3f3753',13)
    for(let j=0;j<20;j++){
      const th=j*Math.PI/19
      line(257+233*Math.cos(th),278-199*Math.sin(th),257+245*Math.cos(th),278-219*Math.sin(th),'#111831',3)
    }
  })
}
for(let x=0;x<1920;x+=47)box(x,711,6,92,navy)
box(0,704,1920,8,navy);box(0,717,1920,3,navy)
box(0,771,1920,64,down(773,835,'#202039','#11132d','#0d1733'))
box(0,813,1920,7,'#4d4764');box(0,836,1920,11,'#12132e')
for(let i=0;i<440;i++)box(r(1920),783+r(31),r(72),r(3),i%4?'#68649153':'#f798674f')
lamp(373,777,1.03);lamp(1755,776,1.03)
path('M1488 703L1906 699L1911 812L1488 718Z',grad(1488,723,1870,723,'#ffe7928f','#ffd97304'))
pool(1500,705,109,'#ffb935b7')
branch(-136,928,.03,1.2,'#0b132b')
branch(1887,1190,-.12,.54,'#0d1530')
flecks(1920,1080,5900,3,1)
await save('bridge.webp',.82)

page(1920,178,583)
box(0,0,1920,178,down(0,178,'#151e4d','#394d87'))
stars(1920,158,181);moon(1631,80,48)
for(let i=0;i<47;i++)box(r(1920),128+r(36),r(132),51,'#263560')
aerial(48,170,.62);aerial(1508,172,.83);aerial(1800,172,1.04)
box(0,159,1920,19,navy);box(0,155,1920,4,'#586094')
await save('roof.webp')

page(168,168,804)
// A single light-scattering tissue above the ink and below ALL lettering.
const paper=a.createImageData(168,168)
for(let i=0;i<paper.data.length;i+=4) {
  let p=r()<.5?255:0
  paper.data.fill(p,i,i+3);paper.data[i+3]=r()<.36?3:r()<.7?8:16
}
a.putImageData(paper,0,0)
await save('tooth.webp',1)
