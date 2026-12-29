// The destination blind stays empty. Set the line number in HTML at (964,62).
page(1140,390,970)
const tyre='#0b1021',red='#ed472e',dusk='#881d30',gold='#ffd074'
const shell='M28 310L23 142Q23 77 48 51Q65 26 144 25L932 18Q1012 18 1054 57Q1084 94 1093 209L1097 284Q1099 316 1079 318L50 328Q28 328 28 310'
oval(562,357,545,22,'#060b1ea3')
path(shell,grad(0,35,0,320,'#ffb56b','#db3d29','#af252b','#fb5437','#dd3926','#921c31'))
clip(shell,()=>{
  path('M17 90Q60 28 166 32L944 24Q1014 24 1062 67L1040 0H44Z','#fdda9a')
  path('M20 111Q35 47 162 47L868 41V74L83 79Q42 80 20 111','#ff7350')
  box(0,214,1150,40,'#ffaf5d')
  box(0,224,1150,18,'#ffdb85')
  box(0,256,1150,6,dusk)
  for(let k=0;k<8;k++){
    let x=22+k*105
    line(x,258,x,330,'#681b3077',2)
    line(x+3,263,x+3,330,'#ffae604c',2)
    for(let i=0;i<5;i++)dot(x+7,269+11*i,1.3,'#66152e')
  }
  path('M24 99Q32 86 55 86L844 80V219L21 226Z','#471a2c')
  for(let i=0;i<7;i++){
    const x=35+i*104,y=95-i
    box(x-3,y-3,99,126,tyre,11)
    box(x,y,93,119,glow(x+55,y+57,89,'#fffac7','#ffe186','#f79445'),9)
    clip('M'+x+' '+y+'h93v119h-93Z',()=>{
      for(let j=0;j<3;j++){
        const d=x+10+j*35
        oval(d,192+r(15),13,24,'#c75d3e')
      }
      pen('M'+(x+10)+' 169V114H'+(x+77)+'V195','#b658387a',3)
      neighbour(x+56,224,.9+r(.31),[3,6,8,2,4,0,1][i],0,i%3===0,'#742236','#db6840')
      if(i!==3)neighbour(x+17,228,.77+r(.33),[4,0,2,8,7,3,5][i],0,i===5,plum)
      path('M'+x+' '+y+'h47l-47 99ZM'+(x+50)+' '+y+'h12l-62 111V99Z','#ffdfab38')
      box(x,y+24,94,5,'#4e2031')
    })
    box(x-2,216-i,99,3,'#ffba61')
  }
  for(const x of [198,719]) {
    dot(x,312,77,dusk);dot(x,312,69,tyre)
    pen('M'+(x-74)+' 318q-4 -80 74 -80q68 0 74 75','#ff7140',6)
  }
  // Twin folding doors.
  box(795,84,124,248,'#29132a',12);box(799,88,116,237,'#923138',9)
  for(const x of [801,859]){
    box(x,92,54,211,navy,7)
    box(x+5,98,44,145,down(96,241,'#ffb14f','#ffd875','#c55a39'),5)
    box(x+5,249,44,45,'#8f2935',4)
    line(x+13,164,x+13,243,'#7f3033',3)
    path('M'+(x+5)+' 171l44 -61v31l-44 66Z','#fff2c556')
  }
  box(798,307,117,6,'#ed7951')
  // Rounded cab with a swept windscreen, cap, scarf, raised fingers, wheel.
  const wind='M928 207V99Q928 85 940 85H1036Q1059 85 1064 120L1076 201Q1077 213 1064 213H934Q928 213 928 207'
  path(wind,glow(997,141,111,'#fff6b8','#ffb749','#f48849'))
  clip(wind,()=>{
    box(927,169,26,66,'#7d2532',10)
    local(969,219,1.52,()=>face(0,plum,'#b55f4f'))
    path('M937 214Q938 165 954 160L980 165L999 209Z',plum)
    path('M951 161L977 164L986 171L970 173L956 187L960 172L946 168Z','#d9382a')
    path('M947 130Q946 97 975 108L989 121L1000 125L969 126L951 135Z','#21162c')
    pen('M950 128Q968 119 987 121',gold,3)
    dot(978,116,3,gold)
    pen('M959 137L988 132L988 140Q978 144 977 134',tyre,2.6)
    line(979,135,985,134,gold,2)
    pen('M972 185L1002 202L1037 185',plum,13)
    pen('M951 181L990 164L1010 128',plum,13)
    local(1011,130,1.3,()=>{a.rotate(.4);path('M-3 0L-9 -9Q-9 -14 -5 -10L-3 -8L-5 -19Q-3 -22 -2 -18L0 -10L1 -23Q3 -25 4 -22L4 -11L7 -20Q10 -23 10 -19L8 -10L12 -16Q17 -17 13 -11L7 -1Z',plum)})
    line(1030,174,1062,197,tyre,6);line(1042,186,1034,224,tyre,7)
    path('M950 85L1007 85L943 208L930 208V136ZM1050 85H1075L1002 213H988Z','#ffdb9c28')
  })
  pen(wind,tyre,7)
  box(911,33,111,46,'#ffaf72',12);box(915,36,103,40,navy,9)
  for(let i=0;i<6;i++)line(941,265+i*7,1009,265+i*7,'#6a1e2d',3)
  for(let i=0;i<9;i++)line(48+i*6,271,48+i*6,300,'#741d2d',3)
  line(34,315,783,310,'#ff8454',3)
  for(let i=0;i<870;i++)box(r(1100),r(322),r(20),r(3),i%2?'#fedc961b':'#8c243214')
})
for(let x of [198,719]) {
  dot(x,312,63,tyre);dot(x,312,51,'#19152a')
  dot(x,312,41,down(280,350,'#96757d','#33243d'))
  dot(x,312,35,tyre);dot(x,312,31,'#41263d')
  for(let j=0;j<8;j++)dot(x+25*Math.cos(j*Math.PI/4),312+25*Math.sin(j*Math.PI/4),3.7,tyre)
  dot(x,312,18,'#a45249');dot(x,312,14,'#611f33')
}
pen('M1051 99L1098 83L1108 105',tyre,6)
box(1096,97,20,37,'#25182b',6);box(1099,99,5,30,'#80343a',4)
for(let x of [40,1023]) {
  box(x-20,297,100,22,navy,7)
  box(x-16,298,94,7,'#966260',5)
}
box(24,251,20,30,'#ff7755',5);dot(34,260,8,warm);pool(34,260,33,'#ff672eb2')
dot(1076,266,25,dusk);dot(1076,266,19,gold);dot(1081,265,14,warm)
pool(1080,269,55,'#ffe062b4')
clip(shell,()=>flecks(1110,319,3500,2.4,1.5))
await save('forty-four.webp',.945)
