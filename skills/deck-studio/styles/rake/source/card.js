/* A small, orthographic paper theatre. All distances are in the plan's units.
   x across, y towards the back, z up. The camera looks from +y at yaw 0. */
function card({width, height, scale, at, yaw=0, tilt=48, ground=null, lamp=[-.64,.14]}) {
  const rad=Math.PI/180, c=Math.cos(yaw*rad), s=Math.sin(yaw*rad),
        t=Math.sin(tilt*rad), u=Math.cos(tilt*rad);
  const [ox,oy]=at, [lx,ly]=lamp;
  const project=([x,y,z])=>[ox+scale*(c*x-s*y), oy+scale*(t*(s*x+c*y)-u*z)];
  const faces=[], feet=[];
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const cross=([x,y,z],[X,Y,Z])=>[y*Z-z*Y,z*X-x*Z,x*Y-y*X];
  const unit=a=>a.map(v=>v/Math.hypot(...a));
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const eye=[s*u,c*u,t], light=unit([lx,ly,1]);

  // A convex cut, or two matching profiles joined with a strip of card.
  function face(points, colour) {
    const n=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    const normal=dot(n,eye)<0?n.map(v=>-v):n;
    faces.push({points,colour,normal});
  }
  function join(a,b,colour) {
    face(a,colour); face(b,colour);
    a.forEach((v,i)=>{
      const j=(i+1)%a.length;
      face([v,a[j],b[j],b[i]],colour);
    });
  }
  function cut(points,shift,colour) {
    join(points,points.map(p=>p.map((v,i)=>v+shift[i])),colour);
  }
  function box(x,y,z,w,d,h,colour) {
    cut([[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],[0,0,h],colour);
  }
  function rod(a,b,r,colour,R=r,count=12) {
    const axis=unit(sub(b,a)), h=unit(cross(axis,Math.abs(axis[2])>.9?[0,1,0]:[0,0,1]));
    const k=cross(axis,h);
    const circle=(p,r)=>Array.from({length:count},(_,i)=>{
      const angle=i*2*Math.PI/count;
      return p.map((v,j)=>v+r*(Math.cos(angle)*h[j]+Math.sin(angle)*k[j]));
    });
    join(circle(a,r),circle(b,R),colour);
  }
  // Footprints give broad penumbras on the worktop; the parts themselves
  // cast onto one another via a depth map seen from the lamp.
  function footprint(x,y,z,w,d,h=0) { feet.push([x,y,z,w,d,h]); }

  // Scan-convert each convex face one horizontal span at a time.
  function paint(w,h,proj,materials) {
    const depth=new Float32Array(w*h).fill(-1e6);
    const id=materials?new Uint32Array(w*h):null;
    faces.forEach(({points},i)=>{
      const p=points.map(proj);
      let lo=h,hi=0;
      for(const [,y] of p){lo=Math.min(lo,y);hi=Math.max(hi,y)}
      for(let y=Math.max(0,Math.ceil(lo));y<Math.min(h,hi);y++){
        let l=Infinity,r=-Infinity,a,b;
        for(let j=0;j<p.length;j++){
          const v=p[j], q=p[(j+1)%p.length];
          if((v[1]<=y)===(q[1]<=y))continue;
          const f=(y-v[1])/(q[1]-v[1]);
          const x=v[0]+(q[0]-v[0])*f, z=v[2]+(q[2]-v[2])*f;
          if(x<l){l=x;a=z}
          if(x>r){r=x;b=z}
        }
        const dz=(b-a)/(r-l);
        for(let x=Math.max(0,Math.ceil(l));x<Math.min(w,r);x++){
          const ix=y*w+x,z=a+(x-l)*dz;
          if(z>depth[ix]){depth[ix]=z;if(id)id[ix]=i}
        }
      }
    });
    return {depth,id};
  }
  function draw(target) {
    const canvas=document.createElement("canvas");
    canvas.width=width; canvas.height=height;
    const ctx=canvas.getContext("2d");
    if(ground!==null)for(const [x,y,z,w,d,h] of feet){
      for(const [opacity,soft,offset] of [[.23,.7,.04],[.18,2.4,.4],[.16,4.2,1]]){
        const lift=z-ground+h*offset;
        // Safari's canvas has no filter, so draw the foot off the card and keep only its shadow.
        ctx.shadowColor="rgba(33,43,47,"+opacity+")";
        ctx.shadowBlur=2*Math.min(26,scale*(soft+.12*lift));
        ctx.shadowOffsetX=2*width;
        ctx.beginPath();
        for(const [a,b] of [[x,y],[x+w,y],[x+w,y+d],[x,y+d]]){
          const [X,Y]=project([a-lx*lift,b-ly*lift,ground]);
          ctx.lineTo(X-2*width,Y);
        }
        ctx.fill();
      }
      ctx.shadowColor="transparent";
    }
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const f of faces)for(const [x,y,z] of f.points){
      left=Math.min(left,x-lx*z); right=Math.max(right,x-lx*z);
      top=Math.min(top,y-ly*z); bottom=Math.max(bottom,y-ly*z);
    }
    const ratio=Math.min(2*scale,2200/Math.max(right-left,bottom-top));
    const sw=Math.ceil((right-left)*ratio)+8,sh=Math.ceil((bottom-top)*ratio)+8;
    const sun=paint(sw,sh,([x,y,z])=>[(x-lx*z-left)*ratio+4,(y-ly*z-top)*ratio+4,z]).depth;
    const w=2*width,h=2*height,px=2*scale;
    const {depth,id}=paint(w,h,p=>{
      const [x,y]=project(p);
      return [2*x-.5,2*y-.5,dot(eye,p)];
    },true);
    const ink=faces.map(({colour,normal:n})=>{
      const diffuse=Math.max(0,dot(n,light));
      const ambient=.745+.042*n[2]+.078*n[1]-.074*n[0];
      return [colour>>16,(colour>>8)&255,colour&255,ambient,.29*diffuse];
    });
    const output=ctx.getImageData(0,0,width,height), data=output.data;
    let seed=1057;
    // Resolve four samples per pixel. Compare with the light's view for cast
    // shadow, and with neighbours at two radii for the dark seat/floor joint.
    for(let Y=0;Y<height;Y++)for(let X=0;X<width;X++){
      const origin=2*(Y*w+X);
      if(depth[origin]<-1e5 && depth[origin+1]<-1e5 &&
         depth[origin+w]<-1e5 && depth[origin+w+1]<-1e5)continue;
      let red=0,green=0,blue=0,hits=0;
      for(let j=0;j<4;j++){
        const a=2*X+(j&1),b=2*Y+(j>>1),i=b*w+a,d=depth[i];
        if(d < -1e5)continue;
        const m=ink[id[i]];
        const A=(a+.5-2*ox)/px,B=(b+.5-2*oy)/px, D=t*B+u*d;
        const x=c*A+s*D,y=c*D-s*A,z=t*d-u*B;
        const ix=(x-lx*z-left)*ratio+4.5|0, iy=(y-ly*z-top)*ratio+4.5|0;
        const k=iy*sw+ix, bias=.88/ratio;
        let shadow=0;
        if(m[4]>.008){
          for(let l=-1;l<=1;l++)for(let n=-1;n<=1;n++)
            if(sun[k+l*sw+n]>z+bias)shadow++;
        }
        let ao=0;
        for(let step=2;step<=8;step+=6){
          const reach=step/px;
          for(let p=0;p<4;p++){
            const jump=(p&1?step:step*w)*(p<2?1:-1);
            const dz=depth[i+jump]-d;
            if(dz>.56*reach && dz<reach*6)ao+=(1-dz/(6*reach))*.043;
          }
        }
        const shade=m[3]+m[4]*(1-shadow/9)-ao;
        red+=m[0]*shade; green+=m[1]*shade; blue+=m[2]*shade;
        hits++;
      }
      if(!hits)continue;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const paper=(seed/4294967296-.5)*8;
      const off=4*(Y*width+X), under=(4-hits)*data[off+3]/255;
      data[off]=(red+data[off]*under)/(hits+under)+paper;
      data[off+1]=(green+data[off+1]*under)/(hits+under)+paper;
      data[off+2]=(blue+data[off+2]*under)/(hits+under)+paper;
      data[off+3]=(hits+under)*63.75;
    }
    ctx.putImageData(output,0,0);
    target.src=canvas.toDataURL();
  }
  return {project,box,cut,rod,face,join,footprint,draw};
}

// An ordered list of actual positions, including aisles and a cross passage.
function plan(spec) {
  const {rows,blocks,spacing,aisle,margin,first,pitch,rise,crossAfter,gap}=spec;
  let x=margin;
  const starts=blocks.map(n=>{const left=x;x+=n*spacing+aisle;return left});
  const width=x-aisle+margin, lines=[];
  for(let r=0;r<rows;r++){
    const y=first+pitch*r+(r<crossAfter?0:gap), z=rise*r;
    const items=[];
    blocks.forEach((n,b)=>{
      for(let j=0;j<n;j++)
        items.push({r,b,j,x:starts[b]+(j+.5)*spacing,y,z});
    });
    lines.push({r,y,z,items});
  }
  return {...spec,width,starts,lines,depth:lines.at(-1).y+pitch/2};
}
