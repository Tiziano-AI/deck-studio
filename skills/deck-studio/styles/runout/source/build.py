"""Typeset the record. Inputs are seconds, including the air between songs."""
from html import escape
from pathlib import Path
from math import sin, cos, radians
from itertools import accumulate
import re

HERE = Path(__file__).parent
INK, PINK, LIME, MILK = "#190f18", "#fa94bf", "#def54a", "#fff9e8"
TAKES = [
    ("Pier Waltz", 270), ("Tar Shoes", 195), ("Bells", 330), ("Rope Trick", 285),
    ("Sea Legs", 240), ("Floodlit", 225), ("Fog Money", 255), ("Last Ferry", 360)
]
A, B = TAKES[:5], TAKES[5:]
encore = A[-1]
final_A, final_B = A[:-1], B+[encore]
LIMIT = 18*60
RIM, PX_PER_MINUTE = 846, 24

def total(side):
    return sum(s for name, s in side)

def clock(s):
    return f"{s//60}:{s%60:02}"

def boundaries(side, zoom=1):
    elapsed = accumulate((s for _,s in side), initial=0)
    return [(RIM-s*PX_PER_MINUTE/60)*zoom for s in elapsed]

def check_story():
    # These are promises made by this particular jacket, not rules for LPs.
    if any(s <= 0 for _,s in TAKES):
        raise ValueError("Give each take a positive length in seconds.")
    if total(final_A) != LIMIT or total(final_B) != LIMIT:
        raise ValueError("The encore no longer fills exactly the spare room. Revisit the move and the sleeve copy.")

def slide(title, classes, body):
    return f'<section class="slide {classes}" data-title="{escape(title)}">\n{body}\n</section>'

def svg(body, alt="", view="0 0 1920 1080", style="left:0;top:0;width:1920px;height:1080px", bleed=False):
    desc = f'role="img" aria-label="{escape(alt)}"' if alt else 'aria-hidden="true"'
    if bleed:
        desc += ' data-bleed'
    return f'<svg {desc} viewBox="{view}" style="{style}">{body}</svg>'

def line(x, y, copy, size, width=0, cls="", css=""):
    align = f"width:{width}px;text-align:center;" if width else ""
    return f'<div class="t {cls}" style="left:{x}px;top:{y}px;font-size:{size}px;{align}{css}">{copy}</div>'

def disc(cx, cy, r):
    return f'<img class="wax" data-bleed alt="" src="images/wax.jpg" style="left:{cx-r}px;top:{cy-r}px;width:{2*r}px;height:{2*r}px">'

def label(cx, cy, r):
    return f'<div class="label" style="left:{cx-r}px;top:{cy-r}px;width:{2*r}px;height:{2*r}px"><div class="hole"></div></div>'

def ring(x, y, r, color, width, opacity=1):
    return f'<circle cx="{x}" cy="{y}" r="{r:g}" fill="none" stroke="{color}" stroke-width="{width:g}" opacity="{opacity}"/>'

def groove_map():
    x,y=365,540
    radii = boundaries(A)
    limit = RIM-PX_PER_MINUTE*LIMIT/60
    outside, inside = radii[-2:]
    assert inside > 301 and len(A)==5
    face = disc(x,y,865) + label(x,y,293)
    face += line(x-261,303,"Sea Legs",76,522,"fat")
    face += line(x-261,386,"THE QUAYLETTES",29,522,css="letter-spacing:.03em")
    face += line(x-251,515,"A",48,120)
    face += line(x+100,522,"33⅓",36,164)
    face += line(x-261,670,f"SIDE A&nbsp;&nbsp;&nbsp;&nbsp;{clock(total(A))}",42,522)
    face += line(x-261,729,"BB–09",28,522,css="letter-spacing:.1em")
    cuts = ring(x,y,(inside+301)/2,"#0a080e",inside-301,.75)
    cuts += "".join(ring(x,y,r,"#08060d",7,.93)+ring(x,y,r+3.5,"#f7eafd",1,.18) for r in radii)
    cuts += ring(x,y,(outside+inside)/2,"#f2327d",outside-inside,.59)
    cuts += ring(x,y,limit,INK,10)+ring(x,y,limit,LIME,5)
    labels = line(x,y-limit-29,clock(LIMIT)+" cut limit",32,cls="threshold")
    # Angles steer the labels, but the dot must always bisect its band.
    angles = [-29.5, -16.6, 0, 81.6, 79.6]
    for i, ((title,duration),r0,r1,degrees) in enumerate(zip(A,radii,radii[1:],angles)):
        theta, r = radians(degrees), (r0+r1)/2
        xx, yy = round(x+r*cos(theta),3), round(y+r*sin(theta),3)
        accent = (title,duration)==encore
        color = "#edff66" if accent else MILK
        length = [242,242,164,242,228][i]
        cuts += f'<path d="M{xx:.3f} {yy}h-{length}" stroke="{color}" stroke-width="2.5"/><circle cx="{xx:.3f}" cy="{yy}" r="6.5" fill="{color}"/>'
        labels += line(round(xx-length,2),yy-39 if accent else yy-43,escape(title)+f'<strong>{clock(duration)}</strong>',
                       32,cls="track"+(" encore" if accent else ""),css=f"width:{length-5}px")
    face += svg(cuts, "Read inwards from the rim. Width measures playing time. The pink encore lies beyond the lime cut limit.",bleed=True)+labels
    face += f"""<h2>Flip<br>“{escape(encore[0])}”<br>over.</h2>
<p>Side A runs {clock(total(A)-LIMIT)} over.<br>On B we’ve got exactly<br>that much room.</p>"""
    k = 540/LIMIT
    used = total(B)*k
    bar = f'<rect width="540" height="65" y="2" fill="none" stroke="{INK}" stroke-width="4"/><rect width="{used}" height="67" fill="{INK}"/>'
    for pos in accumulate(t for title,t in B):
        bar += f'<path d="M{pos*k} 2v63" stroke="{PINK}" stroke-width="3"/>'
    bar += f'<path d="M{used} 67v8M540 67v8" stroke="{INK}" stroke-width="3"/>'
    face += '<div class="strip"><b>Side B now</b>'
    face += svg(bar,"Side B with space left at the end.","-2 0 544 76","width:544px;height:76px;margin-left:-2px")
    face += line(0,142,"0:00",30)+line(used-40,142,clock(total(B)),30,80)+line(500,142,clock(LIMIT),30,80)
    face += line(used,77,clock(LIMIT-total(B)),33,540-used)
    return slide(f"Flip {encore[0]} over", "cut pink", face+"</div>")

def art(name, tags=""):
    return (HERE/f"{name}.svg").read_text().replace("<svg ",f"<svg {tags} ",1)

def cover():
    return slide("Sea Legs · The Quaylettes", "cover pink",
        art("ferry",'style="left:889px;top:7px;width:1040px;height:1040px" data-bleed')+
        '<div class="t group">THE QUAYLETTES</div><h1>Sea<br><span>Legs</span></h1>'+
        '<div class="t venue">Live at Slip Nine</div>'+
        art("imprint",'class="stamp"')+line(768,948,"BB–09",31,200,css="letter-spacing:.065em")+
        '<div class="stock"></div>')

def notes():
    frame = "".join(ring(437,540,rr,LIME,w) for rr,w in [(383,6),(399,2),(413,2),(427,9),(449,2),(472,1),(504,1),(532,1),(568,1)])
    return slide("The pier sang the encore", "liner", svg(frame,bleed=True)+
        art("imprint",'style="color:var(--lime);left:345px;top:230px;width:122px;transform:rotate(-8deg)"')+
        """<h2>The pier<br>sang the<br>encore.</h2>
<div class="note milk">
<p>We’d finished the matinee with “Rope Trick”. I was halfway down the gangway with my snare when somebody in the ferry queue started singing “Sea Legs”.</p>
<p>I went back for my sticks. By the time I got there they’d done the whole song, right down to my drum break. You can hear them singing that too.</p>
<div class="pen">Nell Vetch</div>
<div class="credit">DRUMS&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;&nbsp;THE QUAYLETTES</div><div class="fold"></div>
</div>""")

def spines():
    allowance = clock(LIMIT) if LIMIT%60 else f"{LIMIT//60} minutes"
    text = f"""<h2>Two<br>shows.<br>One LP.</h2>
<p>Our cut allows <b>{allowance}</b><br>per side, applause included.<br><br>
First running order:<br>A&nbsp;&nbsp;&nbsp;&nbsp;Matinee&nbsp;&nbsp;&nbsp;&nbsp;<b>{clock(total(A))}</b><br>B&nbsp;&nbsp;&nbsp;&nbsp;Evening&nbsp;&nbsp;&nbsp;&nbsp;<b>{clock(total(B))}</b></p>"""
    for i, (song,sec) in enumerate(TAKES):
        code = f"A{i+1}" if i<len(A) else f"B{i+1-len(A)}"
        left, top, width = 728, 74+i*110+(48 if i>=len(A) else 0), 3.1*sec
        color = LIME if (song,sec)==encore else PINK if i<len(A) else MILK
        text += f'<div class="spine" style="left:{left}px;top:{top}px;width:{width:g}px;--stock:{color}">'
        text += art("imprint",'class="brand"')
        text += f'<span class="num">{code}</span><span class="title">{escape(song)}</span><span class="duration">{clock(sec)}</span></div>\n'
    return slide("Two shows, one LP", "shelf", text)

def lathe():
    return slide("One minute, one width", "lathe lime",
        disc(1200,2320,1860)+art("head",'style="left:0;top:0;width:1920px;height:1080px"')+
        """<div class="stock"></div><h2>One minute,<br>one width.</h2>
<p>Our cutter moves inwards at a steady speed as the lacquer turns.<br>Twice the playing time takes twice the width.</p>""")

def schedule():
    content=""
    for letter, side, heading in (("A",final_A,"Matinee"),("B",final_B,"Evening + encore")):
        content += f"""<div class="page {'night' if letter=='B' else ''}">
<h2>Side {letter}</h2><div class="set">{heading}</div>
<table aria-label="Proposed side {letter}"><thead><tr><th>TRACK</th><th>CUE</th><th>LENGTH</th></tr></thead><tbody>"""
        start=0
        for take in side:
            title, duration=take
            color = ' class="moved"' if take==encore else ''
            content+=f'<tr{color}><th scope="row">{escape(title)}</th><td>{clock(start)}</td><td>{clock(duration)}</td></tr>\n'
            start+=duration
        content+=f'</tbody><tfoot><tr><th scope="row" colspan="2">Playing time</th><td>{clock(start)}</td></tr></tfoot></table></div>'
    return slide("The new running order", "spread",
        content+art("shore",'style="bottom:0;left:0;width:1920px;height:305px"')+'<div class="stock"></div>')

def dedication(x, y, radius, size):
    text = ""
    for word,angle in zip(["For","the","people","who","sang","the","drums."],[21.5,16.0,9.3,1.9,-4.5,-10.65,-18.3]):
        a=radians(angle)
        text += line(round(x-radius*sin(a),1),round(y+radius*cos(a),1),word,size,cls="script",css=f"--angle:{angle}deg")
    return text

def inscription():
    x,y=960,-1280
    varnish = """<defs><linearGradient id="ebony">
<stop offset=".20" stop-color="#131019"/><stop offset=".32" stop-color="#231c25"/>
<stop offset=".396" stop-color="#4f4349"/><stop offset=".447" stop-color="#2c252c"/>
<stop offset=".56" stop-color="#130e16"/><stop offset=".656" stop-color="#382c37"/>
<stop offset=".69" stop-color="#423443"/><stop offset=".8" stop-color="#140f17"/>
</linearGradient></defs>"""
    varnish += f'<circle cx="{x}" cy="{y}" r="2150" fill="url(#ebony)"/>'
    for r in (2150,2140,2116,1720,1647,1634):
        varnish += ring(x,y,r,"#080609",7,.8)+ring(x,y,r+4,"#e4dfe8",2,.33)
    varnish += f'<circle cx="{x}" cy="{y}" r="1590" fill="{LIME}" stroke="#c5d53c" stroke-width="16"/>'
    varnish += ring(x,y,1542,"#5a5922",9,.66)+ring(x,y,1550,"#efff9a",4,.94)
    body = disc(x,y,3300)+svg(varnish,"A dedication scratched in the dead wax between the last groove and the label.",bleed=True)
    body += '<div class="stock"></div>'+line(642,109,"BB–09&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;B",48,636,css="letter-spacing:.065em")
    body += dedication(x,y,1903,116)
    return slide("For the people who sang the drums", "etched", body)

def close():
    x,y=1390,540
    zoom = 1.34
    body = disc(x,y,865*zoom)
    stops = boundaries(final_B, zoom)
    cut = """<defs><linearGradient id="silence"><stop stop-color="#18131c"/>
<stop offset=".29" stop-color="#3c3540"/><stop offset=".4" stop-color="#131018"/>
<stop offset=".67" stop-color="#221c24"/><stop offset=".83" stop-color="#403946"/>
<stop offset="1" stop-color="#0c090f"/></linearGradient></defs>"""
    cut += f'<circle cx="{x}" cy="{y}" r="{stops[-1]:g}" fill="url(#silence)"/>'
    cut += ring(x,y,423,"#09070e",5)+ring(x,y,426,"#827780",1.5)+ring(x,y,438,"#080610",3)
    cut += "".join(ring(x,y,r,"#090711",9) for r in stops)
    cut += ring(x,y,(stops[-2]+stops[-1])/2,"#fa337e",stops[-2]-stops[-1],.58)
    body += svg(cut, "The encore is now the last band on side B.",bleed=True)+label(x,y,403)
    body += dedication(x,y,486,30)
    body += art("imprint",f'style="width:85px;left:{x-43}px;top:176px"')
    body += line(x-385,269,"The ferry queue",66,770,"fat")+line(x-385,351,"LEAD VOCALS",32,770,css="letter-spacing:.1em")
    body += line(x-316,498,"B",82,130)+line(x+160,519,"33⅓",48,180)
    body += line(x-350,687,"THE QUAYLETTES",33,700,css="letter-spacing:.05em")+line(x-352,730,f"B{len(final_B)}&nbsp;&nbsp;&nbsp;&nbsp;{escape(encore[0])}&nbsp;&nbsp;&nbsp;&nbsp;{clock(encore[1])}",48,704)
    body += line(x-305,801,"BB–09&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;&nbsp;B",31,610,css="letter-spacing:.065em")
    body += """<div class="jacket pink"><h2>Give the<br>queue<br>top billing.</h2>
<p>Approve the new order<br>and put this credit<br>on the label.</p></div>"""
    return slide("Give the queue top billing", "last pink", body)

def publish(pages):
    css, page = (HERE / "jacket.css").read_text(), HERE.parent/"deck.html"
    # The viewing distance you wrote on the page's <body> stays there.
    distance = re.search(r'<body[^>]*?(\sdata-viewing-distance=(?:"[^"]*"|[^\s">]+))', page.read_text()) if page.exists() else None
    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sea Legs · The Quaylettes live at Slip Nine</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="runtime/deck-stage.css">
<style>{css}</style></head>
<body data-web-slides-studio{distance[1] if distance else ''}><div class="deck-viewport"><main class="deck-stage" aria-live="polite">
"""+"\n".join(pages).replace('class="slide ', 'class="slide active ',1)+"""
</main></div><script src="runtime/deck-stage.js"></script></body></html>
"""
    page.write_text(doc)

if __name__=="__main__":
    check_story()
    publish([cover(), notes(), spines(), lathe(), groove_map(), schedule(), inscription(), close()])
