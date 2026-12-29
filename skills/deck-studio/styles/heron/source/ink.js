// Small brush box. All drawings face the room, never the printed text.
const canvas = document.createElement('canvas'), a = canvas.getContext('2d')
const navy = '#0e1530', plum = '#502039', warm = '#fff3bb'
let state = 0
function page(w,h,seed=44,scale=1) {
  canvas.width=w*scale; canvas.height=h*scale
  a.scale(scale,scale); state=seed
  a.lineJoin=a.lineCap='round'
}
function save(name,q=.935) {
  const format=name.endsWith('png')?'image/png':'image/webp'
  return saveArt(name,canvas.toDataURL(format,q))
}
const r=(n=1)=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)*n
function local(x,y,s,fn,v=s) { a.save();a.translate(x,y);a.scale(s,v);fn();a.restore() }
function clip(d,fn) { a.save();a.clip(new Path2D(d));fn();a.restore() }
function path(d,c) { a.fillStyle=c;a.fill(new Path2D(d)) }
function pen(d,c,w=1) { a.strokeStyle=c;a.lineWidth=w;a.stroke(new Path2D(d)) }
function box(x,y,w,h,c,b=0) {
  a.fillStyle=c
  if(!b) a.fillRect(x,y,w,h)
  else {a.beginPath();a.roundRect(x,y,w,h,b);a.fill()}
}
function oval(x,y,u,v,c,t=0) {
  a.fillStyle=c;a.beginPath();a.ellipse(x,y,u,v,t,0,Math.PI*2);a.fill()
}
function dot(x,y,u,c) {oval(x,y,u,u,c)}
function line(x,y,X,Y,c,w=1) {a.strokeStyle=c;a.lineWidth=w;a.beginPath();a.moveTo(x,y);a.lineTo(X,Y);a.stroke()}
function tint(g,stops) {
  stops.forEach((v,i)=>g.addColorStop(i/(stops.length-1),v));return g
}
const grad=(x,y,X,Y,...stops)=>tint(a.createLinearGradient(x,y,X,Y),stops)
const down=(y,Y,...stops)=>grad(0,y,0,Y,...stops)
const glow=(x,y,u,...stops)=>tint(a.createRadialGradient(x,y,0,x,y,u),stops)
function pool(x,y,u,c) {dot(x,y,u,glow(x,y,u,c,c.slice(0,7)+'00'))}
function stars(w,h,n) {
  for(let i=0;i<n;i++) {
    let x=r(w),y=r(h),z=r()**3*1.65+.35
    dot(x,y,z,'#fff5bf93')
    if(z>1.92) {oval(x,y,.8,6,warm);oval(x,y,4,.7,warm);pool(x,y,13,'#fffebe60')}
  }
}
function leaf(x,y,t,s,c) {
  local(x,y,s,()=>{a.rotate(t);path('M0 0Q-10 -10 -3 -20L2 -31Q15 -13 0 0',c)})
}
function flecks(w,h,n,dx=2,dy=2) {
  for(let i=0;i<n;i++) {
    const x=r(w),y=r(h)
    box(x,y,.5+r(dx),.5+r(dy),i%2?'#f8eabd17':'#100c2b21')
  }
}
