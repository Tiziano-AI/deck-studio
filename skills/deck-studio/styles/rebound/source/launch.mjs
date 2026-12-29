// A fictional Friday at Larch Tennis Club. Edit these cases, then check the spoken copy.
import { signal, txt, title, big, middle, end, ink, path, datum, floor, ruler, ball, page, save, n, shadow } from './wall.mjs';

const line = 120, diameter = 6.7, drop = 254, cents = 50;
const sample = [132,119,143,130,138,43,124,136];
const before = 64, after = sample[1];
const passed = sample.filter(h=>h>=line).length;
const bags = [
  // Tag, received, reached the mark, ready (minutes from Friday 18:00)
  ['A', 6, 4,-18], ['B',10,8,-12], ['C',4,2,-3],
  ['E', 6, 5,  0], ['D',sample.length,passed,7], ['F',6,3,11]
];
const euro = amount => '€'+(amount/100).toFixed(2);
const clock = offset => new Date((18*60+offset)*60000).toISOString().slice(11,16);
const bill = (count,delay) => delay>0?0:count*cents;
const total = fn => bags.reduce((t,row)=>t+fn(...row),0);
const deadline = bags.find(([tag])=>tag==='D')[3];

function short() {
  const scale = 104, Y=h=>754+(line-h)*scale;
  const d=diameter*scale;
  let paint = shadow('opening',1370,Y(after)-d*.39,d) + ruler(Y,116,128,10);
  paint += datum(Y(line),401,1602) + path('M401 '+Y(after)+'H1602',5) +
    path('M1837 '+Y(line)+'H1920',7,signal);
  let labels = '';
  for(let h=118;h<=126;h++) {
    if(h===line || h===after) continue;
    labels+=end(h,1810,Y(h)-19,31);
  }
  return page('One centimetre short','clay',
    ink(paint) + labels +
    ball('short',1300,Y(after),d,'A ball at the top of its bounce, its underside a centimetre below the fee line.') +
    title('1 cm<br>SHORT.',62,32,260,'line-height:.856;') +
    txt('Repop charges only if your tennis<br>ball bounces at least 120 cm.',77,522,47) +
    txt('50 cents',77,Y(line)-35,52,'acid') + txt('No charge',77,Y(after)-34,52) +
    end('120 cm',1810,Y(line)-24,49,'bold acid') + end('119 cm',1810,Y(after)-24,49,'bold'),
    'Hold up the second ball from bag D. Point out the fluorescent tape on the real test wall. Say: “We tried Repop here last Friday. I want to start with one we couldn’t bring back.” This is an illustration of the earlier test, not today’s live result.');
}

function chamber() {
  const T=h=>136+16.5*h;
  let paint=ruler(T,0,8,6,6)+datum(T(48),936)+path('M936 136H1920',6);
  let ticks='';
  for(let hour=6;hour<48;hour+=6) ticks+=end(hour,1810,T(hour)-20,32);
  return page('48 hours under pressure','blue',
    ink(paint)+ticks+
    title('48 HOURS<br>UNDER<br>PRESSURE.',64,220,186,'line-height:.94;') +
    big('0 h',937,42,86)+
    txt('We number your flat tennis balls<br>and record how high each bounces.<br>Then we seal the whole batch<br>in our pressure chamber.',945,191,42) +
    txt('Two days later we test each ball<br>again. You get both readings and<br>all your balls back, even the ones<br>that fall short.',945,658,42) +
    big('48 h',937,939,86,'acid'),
    'Show a numbered ball, its matching ticket and the closed chamber beside the test wall. Say: “That’s your own ball coming back. We don’t swap it for a better one.” The clock here is time under pressure; the club pickup window includes the two tests as well.');
}

function exposure() {
  // Orthographic close-up: a moving time strip, not a sideways throw.
  const g=981, interval=.02, impact=Math.sqrt(2*drop/g), returnSpeed=Math.sqrt(2*g*after);
  const scale=26, base=958, Y=h=>base-h*scale;
  let paint=floor(base)+ruler(Y,0,8,5,5), images='', labels='', shades='';
  for(let i=0;i<6;i++) {
    const time=(i-2)*interval, x=159+i*296;
    const height=time<0 ? drop-g*(impact+time)**2/2 : returnSpeed*time-g*time**2/2;
    const d=diameter*scale;
    shades+=shadow('strobe-'+i,x+d*(.18-i*.014),Y(height)-d*.34,d);
    paint+=path('M'+x+' 968v16',4);
    if(!time) paint+='<ellipse cx="'+x+'" cy="957" rx="97" ry="9" fill="#6a1a0a"/>';
    images+=ball('flash-'+i,x,Y(height),diameter*scale,'',time===0?.85:1);
    labels+=middle((i<2?'−':i===2?'':'+')+Math.abs(i-2)*20+' ms',x,991,36);
  }
  for(let cm=5;cm<=35;cm+=5) labels+=end(cm,1817,Y(cm)-19,30,'',75);
  return page('One drop','clay',
    ink(shades+paint,'One ball falling and rebounding. Each flash is 20 milliseconds after the last; contact is time zero.')+
    images+labels+txt('cm',1764,874,31)+
    title('ONE DROP.',376,52,161,'text-align:center;width:940px;') +
    middle('We let go at 2.54 metres. At the top',846,240,41,'',836)+
    middle('of the first bounce, we read the height',846,292,41,'',836)+
    middle('of the ball’s bottom edge.',846,344,41,'',728)+
    middle('The view ends 60 ms after impact.',846,411,34,'',836),
    'Show the level release at 2.54 metres, the height at which new balls are tested, the same hard surface and a fixed side camera. Ask a member to pick one treated ball. Drop once without a push. Freeze the first peak and read the bottom edge together. If it misses, say: “Below 120. We charge zero for that ball.” Write it down. No second try. If the camera fails, say: “No reading, no fee.” The illustration spreads a vertical drop across time.');
}

function gain() {
  const s=11.6, Y=h=>211+(after-h)*s, x=1600;
  let paint=ruler(Y,8,28,5,5)+datum(Y(line),1013,1920);
  let labels='';
  for(let cm=70;cm<=110;cm+=10) labels+=end(cm,1810,Y(cm)-20,32);
  for(const [h,image] of [[after,'flash-5'],[before,'flash-1']]) {
    paint+=path('M0 '+Y(h)+'H1920',5);
    labels+=ball(image,x,Y(h),s*diameter);
  }
  paint+=path('M106 '+Y(after)+'V'+Y(before)+'M68 '+(Y(after)+43)+'l38 -38l38 38M68 '+(Y(before)-43)+'l38 38l38 -38',9);
  return page('A gain of 55 cm still costs nothing','clay',
    ink(paint,'Ball 2 in bag D went from 64 cm to 119 cm. The line is 120 cm.')+
    labels+end('120 cm fee line',1480,Y(line)-87,58,'bold acid',485) +
    big(after+' cm',63,46,142)+txt('After 48 hours',545,104,46)+
    big(before+' cm',66,875,142)+txt('Before',545,935,46)+
    title('+'+(after-before)+' cm',223,246,446)+
    txt('Ball 2 in bag D still missed the line. No charge.',248,687,59),
    'Bring back the ticket for the ball in the opening close-up. Say: “Here are both readings for that same ball. We don’t charge for the improvement. We charge only if the second test reaches the mark.” The little balls are life-size relative to this ruler.');
}

function batch() {
  const base=972, s=4.48, Y=h=>base-s*h;
  let paint=floor(base)+ruler(Y,0,8,5,20);
  let labels='';
  let start=0;
  sample.forEach((value,i)=>{
    const x=413+187*i, y=n(Y(value)), met=value>=line;
    if(Math.abs(y-Y(line))<12) {
      paint+=datum(Y(line),start,x-85);
      start=x+85;
    }
    const edge=met?y:y+109;
    paint+=path('M'+x+' '+base+'V'+edge,11)+path('M'+(x-60)+' '+y+'h120',11);
    labels+=middle(value,x,met?y-98:y+9,86,'bold',162)+
      middle(euro(met?cents:0),x,998,34,'',162);
  });
  return page('Six of eight made it','blue',
    ink(paint+datum(Y(line),start,1833)+path('M1837 '+n(Y(line))+'H1920',7,signal),'The eight final heights in bag D, in centimetres, with each ball’s fee directly below.')+
    title('SIX MADE IT.',66,40,152,'letter-spacing:.002em;')+
    txt('Each ball that reaches the line earns<br>us 50 cents. For bag D, that’s €3.',1028,61,43)+
    big('120 cm',69,Y(line)-94,82,'acid')+txt('Fee starts here',76,Y(line)+19,32,'acid')+
    txt('Bounce<br>height in cm',76,814,37)+labels+txt('Fee per ball',76,998,34),
    'Lay out all eight balls in ticket order. Read the second and sixth results first: “119 and 43. We couldn’t get either of these over the line. Both go back at no charge.” Count the six fees with the room. Keep the ticket: this is the bounce fee before the pickup guarantee.');
}

function late() {
  const cut=960, X=m=>cut+60*m, y=521;
  let paint=path('M0 '+y+'H1920',8)+path('M960 0V571M960 694V1080',8,signal,'31 14');
  for(let m=-16;m<=16;m++) {
    if(!m || m===deadline) continue;
    paint+=path('M'+X(m)+' '+y+'v'+(m%5?31:65),m%5?4:7);
  }
  paint+=path('M'+X(deadline)+' '+(y-48)+'v126',11);
  return page('Seven minutes late','blue',
    ink(paint,'The pickup deadline is 18:00. Bag D was ready seven minutes later.')+
    title('€3.00',64,47,322)+big('€0.00',1069,47,322)+
    txt('Bag D’s bounce fee',81,383,44)+txt('What the player paid',1086,383,44)+
    middle('17:50',X(-10),604,34)+middle('17:55',X(-5),604,34)+
    middle('18:00',cut,608,72,'bold acid',225)+middle(clock(deadline),X(deadline),608,72,'bold',282)+
    txt('We had until six on Friday to get<br>all eight balls back to the desk.',76,796,47)+
    txt('We were seven minutes late.<br>Late bags are free.',1080,796,47),
    'Turn the ticket over and show the actual ready stamp, not the time the player arrived. Say: “This time we missed the line. Seven minutes late means you owe us nothing for the entire bag.” Draw the zero on the ticket before handing it back. A bag ready exactly at six is on time.',cut);
}

function ledger() {
  const scale = 14, zero = 316;
  const graph = (tag,delta) => {
    const x=zero+delta*scale;
    return '<svg role="img" aria-label="Bag '+tag+': '+ (delta ? Math.abs(delta)+' minutes '+(delta<0?'early':'late'):'on time')+
      '" width="562" height="86" viewBox="0 0 562 86">'+
      path('M'+zero+' 0V86',5,signal,'13 9')+
      path('M'+zero+' 43H'+x,10)+path('M'+x+' 21V65',10)+'</svg>';
  };
  const rows = bags.map(([tag,count,met,dt])=>
    '<tr><th scope="row">'+tag+'</th><td>'+count+'</td><td>'+met+'</td><td>'+euro(met*cents)+
    '</td><td>'+clock(dt)+'</td><td class="when">'+graph(tag,dt)+'</td><td>'+euro(bill(met,dt))+'</td></tr>').join('\n');
  const table = `<table class="ledger" aria-label="Last Friday at Larch Tennis Club">
<colgroup>${[118,148,228,223,224,610,217].map(w=>'<col style="width:'+w+'px">').join('')}</colgroup>
<thead><tr><th scope="col">Bag</th><th scope="col">Balls</th><th scope="col">120 cm+</th><th scope="col">Fee</th><th scope="col">Ready</th><th scope="col" class="when">Minutes from 18:00</th><th scope="col">Paid</th></tr></thead>
<tbody>
${rows}
</tbody>
<tfoot><tr><th scope="row">All</th><td>${total((_,count)=>count)}</td><td>${total((_,c,p)=>p)}</td><td>${euro(total((_,c,p)=>p*cents))}</td><td></td><td></td><td>${euro(total((_,c,p,d)=>bill(p,d)))}</td></tr></tfoot>
</table>\n`;
  return page('Two late bags','blue',
    title('TWO LATE BAGS.',69,40,142,'letter-spacing:.002em;') +
    txt('Last Friday we waived €4.50. Bags D and F<br>were still on our bench at six.',1145,65,35) + table,
    'Put last Friday’s six tickets on the desk in order. Point to E: ready at exactly six, so the fee stands. Then show D and F. Say: “We missed both deadlines. Those two players paid nothing.” The fee column is before the time guarantee. Leave the ledger up for questions.');
}

function invitation() {
  return page('Bring your worst','clay',
    ball('old',1556,1174,1240,'Close-up of a worn tennis ball with clay ground into its felt.',1,true)+
    title('BRING<br>YOUR<br>WORST.',65,34,233,'line-height:.91;letter-spacing:0;')+
    ink(datum(750,0,918))+
    txt('Larch Tennis Club, front desk',77,787,49)+
    txt('Drop off by Tuesday at 18:00.<br>Pick up Friday at 18:00.',78,882,42),
    'Walk to the club desk with the scuffed ball. Say: “Bring the bag you were about to throw away. We’ll test every one.” Offer a numbered ticket and ask for the first bag. If this whole bag fails the bounce test, say: “None made it. Take them all back. You owe nothing.”');
}

save([short(),chamber(),exposure(),gain(),batch(),late(),ledger(),invitation()]);
