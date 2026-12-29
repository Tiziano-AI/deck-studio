// Indigo bakery apron. The loop, ties and hem are drawn independently of the prose.
page(660,1080,205)
const honey='#ffc065', piping='#ffe1a5', blue='#25365d'
for(let x=254;x<660;x+=87) {
  box(x,0,3,1080,'#bf5a373d')
  for(let y=-42;y<1080;y+=86) {
    local(x+46,y,1,()=>{
      path('M0 0Q-42 26 0 57Q42 26 0 0Z','#f6793829')
      leaf(0,39,.33,.7,'#ffb35d66')
    })
  }
}
path('M284 87L372 114L488 302L658 468L660 1080H94L203 665L270 331L347 321Z','#96113231')
box(199,36,461,100,down(36,136,'#c16635','#a8402c','#672037'),6)
box(199,128,461,7,'#54172d')
for(let i=0;i<445;i++)box(200+r(450),37+r(90),r(162),r(3),i%2?'#e7924642':'#440e2217')
for(let x of [283,542]){
  oval(x,89,29,39,'#631831');oval(x,85,27,36,'#ed9354')
  pen('M'+x+' 94q0 54 28 54q19 0 10 -63','#662137',20)
  pen('M'+(x-3)+' 91q4 60 30 55q12 0 10 -59','#de8538',11)
  dot(x+36,80,15,'#8e3330');dot(x+33,78,13,honey)
  dot(x+29,74,5,warm)
}
const strap='M163 376L279 131Q290 111 314 123Q338 132 407 351'
pen(strap,navy,35);pen(strap,blue,28);pen(strap,'#727dac',3)
pen('M121 528Q45 568 111 759Q125 842 55 929M467 522Q613 578 534 700T571 982',navy,28)
pen('M104 536Q42 553 103 750T48 931M474 523Q613 580 525 703T566 978','#526599',5)
const cloth='M167 303Q260 325 398 278Q379 446 500 515Q469 700 606 1088H9Q90 744 75 539Q178 460 167 303Z'
path(cloth,grad(37,111,559,97,'#101938','#2f4979','#3a4e7e','#1a2543','#354878'))
clip(cloth,()=>{
  for(let x=2;x<590;x+=26) {
    const d='M'+(x*.59+135)+' 256C'+[x,506,x*1.04+19,661,x*1.22-83,1094].join(' ')
    pen(d,'#d7dbc0a3',4)
  }
  path('M193 305Q248 431 180 527L82 552L144 532L152 862L202 793L192 1080L265 1080L247 624L307 519L338 857L441 1080H610L580 751L430 663L372 495L389 269Z','#0a143855')
  pen('M171 315Q249 352 401 289M160 323Q150 477 71 527M398 281Q377 433 519 511',navy,13)
  pen('M177 328Q248 357 394 301M178 329Q173 478 76 546M382 300Q369 464 503 524','#8193b2',3)
  // Flour from a worktop and the chalk seam of a worn pocket.
  for(let i=0;i<2600;i++) {
    let t=r(6.28),d=r(132)
    oval(220+Math.sin(t)*d,545+Math.cos(t)*d*.67,r(3),r(2),'#fbeac62a')
  }
  path('M197 640L419 610L439 826Q399 882 228 858Z','#192647')
  pen('M210 655L410 626L425 816Q388 866 238 850L210 655','#9f9e9c',3)
  path('M172 651L396 622L410 647L214 674Z','#6277a3')
  // Gingham cloth tucked through the pocket.
  const towel='M284 655Q336 609 389 621Q404 710 468 869L391 874L325 935Q286 837 302 783Z'
  path(towel,'#ffdfa3')
  clip(towel,()=>{
    for(let i=0;i<10;i++) {
      pen('M'+(250+i*25)+' 605q7 141 88 336','#c132329e',13)
      pen('M267 '+(686+i*36)+'l199 -86','#ae2937a6',17)
    }
    path('M307 621L398 886L399 919L347 925Z','#8d2a3d47')
  })
  flecks(660,1080,1300,2,2)
})
pen(cloth,'#101939',6)
for(let [x,y] of [[187,336],[379,311]]) {
  dot(x,y,12,navy);dot(x,y,7,honey);dot(x,y,3,'#9b3c2c')
}
await save('apron.webp',.82)
