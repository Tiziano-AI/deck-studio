// A face seen from below. Nose, fringe, second chin, different head shapes.
function face(hair,c,m) {
  path('M-8 -38L-8 -44Q-18 -55 -8 -61Q3 -67 10 -57L10 -53L13 -50L10 -49Q10 -42 4 -42L4 -35Z',c)
  switch(hair%9) {
    case 0: dot(-10,-61,6,c);pen('M-14 -64q4 -7 8 -1',m,1.3);break
    case 1: path('M-12 -54Q-12 -69 1 -65Q9 -66 12 -58L-1 -58L-3 -50L-4 -57L-7 -50Q-12 -45 -6 -37L-21 -38Q-13 -44 -12 -54',c);break
    case 2: path('M-17 -55Q-14 -67 0 -65L10 -60L17 -59L16 -57L-12 -53Z',c)
      pen('M-11 -60L6 -62',m,1.6);break
    case 3: for(let i=0;i<8;i++)dot(-5+Math.cos(i*.7)*9,-55+Math.sin(i*.7)*9,5+r(1.7),c);break
    case 4: path('M-15 -54Q-14 -67 -5 -64Q6 -69 13 -58L0 -60Q-1 -52 -9 -52L-6 -44Z',c)
      pen('M-10 -59Q-4 -64 3 -62',m,1.6);break
    case 5: path('M-14 -54Q-12 -69 -4 -65Q6 -69 12 -63Q14 -57 7 -57L-1 -57L-7 -46Z',c);break
    case 6: dot(-6,-62,5,c);dot(5,-62,5,c);pen('M-10 -49l16 -5',c,1.4);break
    case 7: path('M-12 -53Q-11 -40 -18 -33L9 -35L5 -44L1 -44Q-9 -52 -5 -62Z',c)
      pen('M-11 -47Q-9 -56 6 -59',m,2);break
    case 8: path('M-4 -50L12 -49Q12 -37 6 -35Q-5 -41 -4 -50',c);break
  }
  if([4,8].includes(hair%9)) {pen('M-3 -53L13 -53L12 -50L7 -50L6 -53',c,1.2);box(7,-53,4,2,m)}
}
// Each pose has a sleeve, forearm and distinct hand angle, in shoulder coordinates.
function arm(x,y,elbow,hand,turn,c) {
  const [u,v]=elbow,[X,Y]=hand
  line(x,y,u,v,c,10);line(u,v,X,Y,c,7)
  local(X,Y,1,()=>{
    a.rotate(turn)
    path('M-2 1L-5 -6Q-5 -8 -3 -7L-2 -5L-3 -12Q-2 -13 -1 -12L0 -7L1 -14Q2 -15 2 -12L2 -7L4 -12Q6 -12 5 -10L4 -5L7 -8Q9 -8 7 -6L3 0Z',c)
  })
}
function neighbour(x,y,z,hair,pose,flip=false,c=plum,m='#a8433c') {
  local(x,y,flip?-z:z,()=>{
    path(hair%3===0?'M-24 0L-17 -28Q-15 -38 -6 -38H5Q14 -38 17 -26L20 0Z':
      'M-17 0L-15 -29Q-14 -35 -6 -37L5 -38Q16 -34 15 -26L16 0Z',c)
    face(hair,c,m)
    if(pose===1) arm(10,-30,[26,-45],[20,-66],-.42,c)
    if(pose===2) arm(11,-29,[28,-34],[38,-51],.67,c)
    if(pose===3) arm(9,-31,[18,-54],[29,-73],.52,c)
    if(pose===4) {arm(-11,-28,[-26,-37],[-32,-57],-.8,c);arm(9,-32,[22,-46],[27,-65],.08,c)}
    if(pose===5) arm(-11,-31,[-22,-51],[-31,-64],-.12,c)
    if(pose===6) {
      pen('M12 -27Q23 -28 18 -48L11 -52M-11 -26Q4 -19 12 -44L7 -47',c,7)
      box(6,-56,16,10,c,2);box(9,-58,7,3,c);dot(15,-51,3,m);dot(15,-51,1.6,c)
    }
    if(pose===7) { // arms folded on the sill
      pen('M12 -29Q24 -21 22 -6L-6 -4M-12 -29Q-24 -21 -22 -6L6 -4',c,7.5)
      pen('M-17 -9Q-2 -3 15 -8',m,1.4)
    }
    if(pose===8) {pen('M9 -31Q20 -39 31 -30L45 -35',c,8);dot(46,-35,4,c)}
    if(hair%2===0) path('M-11 -40Q-4 -36 7 -39L9 -34L-4 -32L-11 -34Z',m)
    else pen('M-9 -36L-2 -29L6 -36',m,1.7)
    if(hair%3===1) for(let j=0;j<3;j++)dot(0,-24+j*9,1.5,m)
    if(hair%4===2)for(let j=0;j<3;j++)line(-11,-25+9*j,11,-25+9*j,m,2.1)
  },z)
}
