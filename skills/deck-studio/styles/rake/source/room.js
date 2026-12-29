/* Rillwick Theatre. One unit = 100 mm in the room. No type in the model. */
const white=0xfffefa, board=0xe7e9e9, core=0xd6d9d9, edge=0xc4c9ca;
const signal=0xff431c, coal=0x262a2d, black=0x12171a;
const stageHeight=8.5, platformHeight=18, platformDepth=14;
const hall={
  rows:12, blocks:[8,8,8], spacing:6, aisle:12, margin:6,
  first:15, pitch:9, rise:1.55, crossAfter:3, gap:30
};
const room=plan(hall);
const held=p=>p.b===1 && p.r>=room.crossAfter;
const removed=p=>p.r===room.rows-1;
const seats=room.lines.flatMap(row=>row.items);
const total=test=>seats.filter(test).length;
const count={
  physical:seats.length, hold:total(held), out:total(removed),
  now:total(p=>!held(p)), after:total(p=>!removed(p)),
  overlap:total(p=>held(p)&&removed(p)),
  recovered:total(p=>held(p)&&!removed(p)),
  lost:total(p=>!held(p)&&removed(p))
};
count.gain=count.after-count.now;

// Three folds and a pair of arm rests. The back is raked and the top corners clipped.
function chair(m,x,y,z,colour) {
  const {box,cut}=m;
  box(x-1.42,y-.9,z,2.84,2.55,.26,edge);
  box(x-.93,y-.38,z+.26,1.86,1.56,3.8,core);
  box(x-2.27,y-2.36,z+3.85,4.54,4.21,.66,colour);
  cut([[-2.29,3.23],[2.29,3.23],[2.29,8],[1.84,8.47],[-1.84,8.47],[-2.29,8]]
    .map(([a,b])=>[x+a,y+1.23+(b-3.23)*.122,z+b]),[0,.8,0],colour);
  for(const a of [-2.64,2.18]){
    box(x+a,y-1.56,z+3.56,.46,3.47,2.23,colour);
    box(x+a-.06,y-1.86,z+5.73,.58,3.82,.38,colour);
  }
}

// A long lens with a flared shade, shoulder, eyecup, handle, tilt head and tripod.
function camera(m,x,y,z) {
  const dark=0x353a3e, steel=0x686f74, rim=0x92999b;
  const box=(a,b,c,w,d,h,col)=>m.box(x+a,y+b,z+c,w,d,h,col);
  const pos=([a,b,c])=>[x+a,y+b,z+c];
  const rod=(a,b,r,col,R=r,n=12)=>m.rod(pos(a),pos(b),r,col,R,n);
  for(const [a,b] of [[-3.4,2.5],[3.4,2.5],[0,-3.65]]){
    rod([a,b,0],[a*.12,b*.12,9.3],.19,black,.33,7);
    rod([a,b,.01],[a,b,.35],.38,coal,.33,7);
    for(const k of [-.26,.26])
      rod([a*.59+k,b*.59,4.35],[a*.12+k,b*.12,9.4],.13,dark,.16,7);
    rod([a*.7,b*.7,3],[0,0,2.6],.11,steel,.11,6);
  }
  rod([0,0,8.9],[0,0,10.05],1.3,coal,1.04);
  rod([-1.38,0,10.42],[1.38,0,10.42],1.1,dark);
  rod([-1.42,0,10.42],[-1.5,0,10.42],.42,rim);
  rod([-1.23,.3,10.7],[-2.52,4.17,9.29],.11,steel);
  rod([-2.47,4,9.36],[-2.72,4.7,9.06],.24,black);
  box(-1.65,-2.16,11,3.3,4.65,.45,black);
  box(-1.63,-1.7,11.45,3.26,4.32,3.06,dark);
  box(-1.33,2.62,11.8,2.66,.92,2.51,black);
  box(-1.7,.32,11.82,.16,1.9,2,coal);
  for(let i=0;i<5;i++)box(-1.82,.55+i*.31,12.24,.15,.105,1.12,steel);
  for(const a of [-1.2,1.1])box(-.34,a,14.51,.68,.34,.73,black);
  box(-.41,-1.3,15.2,.82,2.92,.27,coal);
  box(-1.17,1.46,14.67,2.34,.78,1.48,black);
  box(-.98,2.25,14.87,1.96,.07,1.08,rim);
  const lens=(a,b,r,col,R=r)=>rod([0,a,12.95],[0,b,12.95],r,col,R,24);
  lens(-1.7,-4.88,1.18,black);
  for(const a of [-1.9,-2.36,-3.4,-3.64,-4.4])lens(a,a-.14,1.31,steel);
  lens(-4.6,-6.26,1.29,coal,1.94);
  lens(-6.26,-6.34,1.94,steel);
  lens(-6.34,-6.39,1.78,black);
  lens(-6.39,-6.45,1.24,0x444c4e);
  lens(-6.45,-6.5,.92,0x151d21);
  rod([-.44,-6.5,13.43],[-.44,-6.54,13.43],.24,0xc3cccc);
}
function riser(m,x,w,y,d,z,bottom=-4) {
  m.box(x,y,bottom,w,d,z-bottom-.6,core);
  m.box(x,y,z-.6,w,d,.6,board);
}
function stage(m,x,w) {
  m.box(x,-9,-4,w,15,stageHeight+3.4,core);
  m.box(x,-9,stageHeight-.6,w,15,.6,white);
  m.box(x+1,5.25,stageHeight,w-2,.35,.05,edge);
}
function platform(m,after,section=false) {
  const {width:w,lines:l,crossAfter:i}=room;
  const x=w/2, y=after?l.at(-1).y:l[i].y-room.pitch/2-.5-platformDepth/2;
  const top=after?l.at(-1).z+4:platformHeight;
  const deck=after?l.at(-1).z:l[i].z;
  const span=after?w-4:room.blocks[1]*room.spacing, depth=after?room.pitch-.08:platformDepth;
  const n=section?6:span;
  m.box(x-n/2,y-depth/2,deck,n,depth,top-deck-.36,coal);
  m.box(x-n/2,y-depth/2,top-.36,n,depth,.36,0x424649);
  for(const shift of section?[0]:[-15,0,15])camera(m,x+shift,y,top);
}
function auditorium(m,mode) {
  const {width:w,depth:d,pitch:p,lines,starts,aisle,crossAfter,gap}=room;
  const after=mode==='after'||mode==='restored';
  m.footprint(-2,-11,-6,w+4,d+13,6);
  m.box(-2,-11,-6,w+4,d+13,2,white);
  m.box(0,d-.1,-3.95,w,.17,.21,edge);
  m.box(0,d-.1,-3.74,w,.17,.45,board);
  m.box(0,-9,-4,w,d+9,3,core);
  stage(m,w/2-36,72);
  let drawn=0,painted=0;
  for(const {r,y,z,items} of lines){
    const front=y-p/2;
    if(r===crossAfter)riser(m,0,w,front-gap,gap,z);
    riser(m,0,w,front,p,z);
    for(const a of starts.slice(1)){
      m.box(a-aisle,front,z,aisle,p/2,.12,white);
      m.box(a-aisle,front+p/2,z,aisle,p/2,.78,white);
    }
    if(r===lines.length-1 && !after){
      // A single outline connecting the three blocks, not a dot on one chair.
      for(const v of [front+.12,front+p-.9])m.box(.42,v,z+.01,w-.84,.78,.85,signal);
      for(const q of [.42,w-1.2])m.box(q,front+.12,z+.01,.78,p-.24,.85,signal);
      m.box(.42,front+p,z-.78,w-.84,.24,.8,signal);
    }
    for(const item of items){
      if(after && removed(item))continue;
      const red=!after && held(item);
      chair(m,item.x,item.y,z,red?signal:white);
      drawn++; if(red)painted++;
    }
  }
  platform(m,after);
  if(mode==='restored'){
    const x=starts[1], w=room.spacing*room.blocks[1];
    for(const a of [x-1.6,x+w+.8])for(const line of lines.slice(crossAfter,-1))
      m.box(a,line.y-p/2,line.z+.8,.86,p,.42,signal);
    for(const [b,z] of [[lines[crossAfter].y-p/2,lines[crossAfter].z],[lines.at(-1).y-p/2-.8,lines.at(-2).z]])
      m.box(x-1.6,b,z+.12,w+3.26,.8,.42,signal);
  }
  if(drawn!==(after?count.after:count.physical) || painted!==(after?0:count.hold))
    throw Error("Seat count does not match model: "+mode);
  return {drawn,painted};
}

// A slice along a seat in the centre bank. At yaw -90 its y and z are
// the two page axes, so the line below can use real model coordinates.
function section(m,after) {
  const {lines,crossAfter:i,gap,pitch,width}=room;
  const x=width/2-3, k=lines.at(-2);
  m.box(x-3,-11,-6,10,room.depth+13,2,white);
  m.box(x-2.1,-9,-4,8.1,room.depth+9,3,board);
  stage(m,x-2,8);
  for(const row of lines){
    if(row.r===i)riser(m,x-2,8,row.y-pitch/2-gap,gap,row.z);
    riser(m,x-2,8,row.y-pitch/2,pitch,row.z);
    if(!after || row.r!==lines.length-1)
      chair(m,x,row.y,row.z,!after && row.r>=i?signal:white);
  }
  platform(m,after,true);
  // Seated figure: shoe, shin, thigh, jacket, profile. The eye is fixed
  // in both sections; the proposed camera sits behind the spectator.
  const shape=points=>m.cut(points.map(([y,z])=>[x-1,k.y+y,k.z+z]),[1.9,0,0],white);
  shape([[-6,0],[-3.4,0],[-3.54,.9],[-5.65,.62]]);
  shape([[-4.53,.61],[-3.37,.4],[-2.25,4.89],[-3.84,5.87]]);
  shape([[-3.87,4.62],[.93,4.54],[.68,6.12],[-3.81,5.88]]);
  shape([[-1.42,5],[1,4.8],[.54,9.78],[-.54,10.48],[-1.37,9.53]]);
  shape([[-.95,9.67],[.06,9.6],[.26,11.38],[-.83,11.38]]);
  shape([[-1.29,10.51],[-.2,10.2],[.59,11.22],[.56,12.41],[-.31,13.07],[-1.42,12.72],[-1.75,11.61]]);
  shape([[-2.04,11.24],[-1.3,11.12],[-1.65,11.96]]);
  m.rod([x-1.28,k.y-.6,k.z+9.3],[x-1.28,k.y-.62,k.z+6.84],.5,board);
  m.rod([x-1.28,k.y-.62,k.z+6.84],[x-1.28,k.y-3.1,k.z+6.61],.41,board);
  const point=[x,6,stageHeight], eye=[x,k.y-1.3,k.z+11.61];
  const rear=lines[i].y-pitch/2-.5;
  const slope=(eye[2]-point[2])/(eye[1]-point[1]);
  const stop=Math.min(rear,point[1]+(platformHeight-point[2])/slope);
  if(stop<rear-platformDepth)throw Error('Sightline misses platform');
  const [a,b]=m.project(point), [e,f]=m.project(eye);
  const [v,w]=m.project([x,stop,point[2]+slope*(stop-point[1])]);
  return {a,b,e,f,v,w};
}

function tray(m,which) {
  const {spacing,blocks,lines}=room, n=blocks[which], w=spacing*n;
  m.footprint(0,0,0,w,8,1.1);
  m.box(0,0,0,w,8,.95,core);
  m.box(0,0,.95,w,8,.24,white);
  const line=lines.at(-1).items.filter(p=>p.b===which);
  for(const p of line)chair(m,(p.j+.5)*spacing,4,1.19,held(p)?signal:white);
  return {drawn:line.length,painted:line.filter(held).length};
}

function exploded(m) {
  const {width:w,depth:d,lines}=room, z=116;
  const inHouse=auditorium(m,'after');
  // Lift the slotted roof along the verticals. A thin skin, ribs and a
  // separate fascia expose the thickness along the cut closest to us.
  m.box(-3,-11,z,w+6,64,2,white);
  m.box(-3,d-22,z,w+6,25,2,white);
  for(const x of [-3,w-14])m.box(x,53,z,17,d-75,2,white);
  for(let i=0;i<8;i++){
    const x=14+i*19;
    m.box(x+3.4,53,z,15.6,d-75,2,white);
    m.box(x+3.4,53,z-3.8,1.3,d-75,3.8,core);
  }
  for(const y of [55,d-24,d])m.box(-3,y,z-4.3,w+6,1.3,4.3,board);
  m.box(-3,d+1.6,z-6,w+6,1.4,8,white);
  for(const x of [-3,w+1])m.box(x,-11,z-6,2,d+14,6,board);
  // The missing row is a parts tray, translated in the plane of the desk.
  const dx=-41,dy=196;
  m.footprint(dx,dy-5,-6,w,10,2.4);
  m.box(dx,dy-5,-6,w,10,1.8,0xc73114);
  m.box(dx,dy-5,-4.2,w,10,.64,signal);
  const bank=lines.at(-1).items;
  for(const p of bank)chair(m,dx+p.x,dy,-3.56,signal);
  return {...inHouse,out:bank.length};
}
