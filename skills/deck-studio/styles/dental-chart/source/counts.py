#!/usr/bin/env python3
"""Two other counts, drawn by the deck's own script: 9 things in one jaw, and 60 as twenty teeth with three readings each.
Writes counts.html beside this file; open it from here. Copy a block into your deck and change the lists."""
import pathlib, re
here = pathlib.Path(__file__).resolve().parent
teeth = re.search(r'<script id="teeth">(.*?)</script>', (here.parent / "deck.html").read_text(), re.S)[1]
(here / "counts.html").write_text("""<!doctype html><meta charset="utf-8"><title>9 and 60</title><style>
@font-face{font-family:"Young Serif";src:url(../fonts/YoungSerif-Regular.ttf)}@font-face{font-family:"Radio Canada Big";src:url(../fonts/RadioCanadaBig.ttf);font-weight:400 700}
*{margin:0;box-sizing:border-box}body{width:1920px;background:#360a13}.f{position:relative;width:1920px;height:1080px;overflow:hidden;font-family:"Radio Canada Big"}svg{position:absolute;inset:0}
.w{position:absolute;transform:translate(-50%,-50%);white-space:nowrap;text-align:center;color:#788b95;font-weight:600}.bad{color:#d3101f;font-weight:700}
.n{color:#f3c3ba;font:40px/1 "Young Serif"}.n.bad{color:#fbfaf6;font-size:62px;font-weight:400}.n i{display:block;font:700 30px/1.25 "Radio Canada Big";color:#ff8f93}
.g{color:#360a13;font:52px/.95 "Young Serif"}.g i{display:block;font:700 28px/1.2 "Radio Canada Big";color:#8f0c26}h1{position:absolute;color:#fbfaf6;font:400 118px/1 "Young Serif";letter-spacing:-.018em;white-space:nowrap}
.f p{position:absolute;color:#f3c3ba;font-size:34px;font-weight:500;line-height:1.3}</style>
<div class="f" id="a"></div><div class="f" id="b"></div>
<script>""" + teeth + """</script>
<script>
const word=(x,y,h,c,s='')=>`<div class="w ${c}" style="left:${x}px;top:${y}px;${s}">${h}</div>`, svg=s=>`<svg viewBox="0 0 1920 1080">${s}</svg>`;
{ // 9 things: half a mouth, twice as large. Every name fits upright under its own tooth, at two heights so neighbours never meet.
  const L=[['roof',11,'pull'],['windows',4],['kitchen',7,'crown'],['lockers',2],['lights',1],['stairs',3],['toilets',9,'root canal'],['fence',5],['gym floor',6,'filling']], k=26.5;
  const j=Teeth.jaw({things:L.map(([name,years,care])=>({name,years,care})),up:true,k,y:474});
  a.innerHTML=svg(j.svg)+j.at.map((t,i)=>{const b=t.worst>=6;return word(...t.number,t.years,b?'bad':'',`font-size:${b?72:52}px`)+word(t.edge[0],i%2?872:804,t.name+(b?`<i>${t.care}</i>`:''),'n'+(b?' bad':''))}).join('')+`<h1 style="left:80px;top:940px">Nine things, one school.</h1>`; }
{ // 60 things: three readings along each of twenty teeth, as gums are really probed. One tooth is a ward, each reading one thing in it.
  const N=['eyes','ward 2','ward 3','theatre','lab','ward 6','X-ray','ward 8','stores','ward 10','ward 11','pharmacy','ward 13','kitchen','ward 15','ward 16','ward 17','ward 18','laundry','clinic'];
  const Y=[[1,2,1],[3,2,2],[2,3,1],[2,8,3],[2,3,4],[1,2,2],[3,1,1],[2,2,5],[1,3,2],[4,2,1],[2,1,1],[1,2,3],[2,2,1],[7,9,6],[1,1,2],[3,4,2],[1,2,1],[2,1,2],[2,3,7],[1,3,2]];
  const T=N.map((name,i)=>({name,years:Y[i]})), k=16.4, cx=1240, u=Teeth.jaw({things:T.slice(0,10),up:true,k,cx,y:356}), l=Teeth.jaw({things:T.slice(10),up:false,k,cx,y:724});
  b.innerHTML=svg(u.svg+l.svg)+[...u.at,...l.at].map((t,i)=>t.years.map((v,j)=>word(...t.read[j],v,v>=6?'bad':'',`font-size:${v>=6?34:28}px`)).join('')
   +(t.worst>=6?word(t.tip[0],t.tip[1]+(i<10?-50:58),`${t.name}<i>${t.years.filter(v=>v>=6).length} of 3</i>`,'g'):'')).join('')
   +`<h1 style="left:80px;top:438px;font-size:84px;line-height:1.04">Sixty checks,<br>five late.</h1>`; }
</script>""")
