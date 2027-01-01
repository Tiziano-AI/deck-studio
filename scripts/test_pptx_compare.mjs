// Run: DECKS_TEST_SKILL_ROOT=/absolute/prepared/deck-studio node --test scripts/test_pptx_compare.mjs
// Exports a small deck, then damages the finished file: the comparison must name each damage, without knowing its
// cause, and nothing on what was left alone.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = process.env.DECKS_TEST_SKILL_ROOT;
if (!root) throw new Error("Set DECKS_TEST_SKILL_ROOT to a prepared Deck Studio package");
const script = (name) => join(resolve(root), "scripts", name);
const { compare, view } = await import(pathToFileURL(script("pptx/compare.mjs")));
const { snapshot } = await import(pathToFileURL(script("pptx/paint.mjs")));
const { captureDeck, DESKTOP } = await import(pathToFileURL(script("capture_runtime.mjs")));
const JSZip = createRequire(script("export_pptx.mjs"))("jszip");

// Each slide, what is done to its part of the file, and what must be said about it. `null` stands for silence.
const card = "position:absolute;left:200px;top:300px;width:700px;height:300px;padding:40px;box-sizing:border-box;font-size:40px";
const covering = (x, y, w, h, color) => `<p:sp><p:nvSpPr><p:cNvPr id="99" name="Cover"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x * 6350}" y="${y * 6350}"/>
  <a:ext cx="${w * 6350}" cy="${h * 6350}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr></p:sp></p:spTree>`;
const recolor = (from, to) => (xml) => xml.replaceAll(new RegExp(`<a:schemeClr val="${from}">.*?</a:schemeClr>`, "gs"), `<a:srgbClr val="${to}"/>`);
const torn = (before, sign) => (xml) => xml.replace(new RegExp(`<a:r>(<a:rPr(?:(?!<a:rPr).)*</a:rPr>)<a:t>${before}[${sign}]`, "s"), (_, look) =>
  `<a:r>${look}<a:t>${before}</a:t></a:r><a:r>${look.replace("<a:rPr", '<a:rPr spc="15000"')}<a:t>${sign}</a:t></a:r><a:r>${look}<a:t>`);
const ramp = "background:linear-gradient(90deg,#d00000,#0040ff);-webkit-background-clip:text;color:transparent";
const cases = {
  "a dark card gone pale": [`<div style="${card};background:#14213d;color:white">Uptime 99.98%</div>`,
    recolor("tx2", "B8C0CC"),
    [/Much lighter/, /<div> "Uptime 99\.98%" at 200,300 \(700×300\)/, /Words hard to read/]],
  "a shape that is gone": ['<svg style="position:absolute;left:300px;top:300px" width="300" height="300" aria-label="Seal"><circle cx="150" cy="150" r="120" fill="#c1121f"/></svg>',
    (xml) => xml.replace(/<p:sp>(?:(?!<p:sp>).)*descr="Seal".*?<\/p:sp>/s, ""), [/Lighter|Another color|missing/i, /"Seal" at 3\d\d,3\d\d \(2\d\d×2\d\d\)/]],
  "a shape beyond its frame": [`<div style="${card};background:#fff;border:2px solid #888">Kept in here</div>`,
    (xml) => xml.replace("</p:spTree>", covering(850, 340, 160, 60, "C1121F")), [/only in the PowerPoint/, /at 8\d\d,3\d\d/]],
  "words under a label": ['<p style="position:absolute;left:200px;top:300px;font-size:40px">Billed during office hours</p>',
    (xml) => xml.replace("</p:spTree>", covering(300, 290, 160, 80, "FFFFFF")), [/Words hidden/, /“during”/]],
  "a number turned round": ['<p style="position:absolute;left:200px;top:300px;font-size:40px">+18.5%</p>',
    (xml) => xml.replaceAll('lang="en-US" sz="2000"', 'lang="ar-SA" sz="2000"'), [/other side of a number/, /“\+18\.5%” reads “%18\.5\+”/]],
  "words in another color": ['<p style="position:absolute;left:200px;top:300px;font-size:40px;color:#b00020">Overdue since May</p>',
    (xml) => xml.replace(/<a:solidFill>(?=<a:schemeClr val="accent).*?<\/a:solidFill>/gs, '<a:solidFill><a:srgbClr val="1D4ED8"/></a:solidFill>'), [/Words in another color/, /“Overdue”, “since”, “May”/]],
  "a figure half its size": ['<p style="position:absolute;left:200px;top:300px;font-size:120px">4,120</p>',
    (xml) => xml.replaceAll('sz="6000"', 'sz="3000"'), [/much narrower/, /“4,120”/]],
  "a paragraph elsewhere": [`<div style="${card};background:#eef">Read this first</div>`,
    (xml) => xml.replace('tIns="253898"', `tIns="${290 * 6350}"`), [/Words in another place/, /run out of their box/]],
  "a strike that runs on": ['<p style="position:absolute;left:200px;top:300px;font-size:40px"><s>$2,400</s> <b>$1,890</b></p>',
    (xml) => xml.replace("$2,400", "$2,400\u00a0\u00a0\u00a0"), [/runs on/, /“\$2,400”/]],
  "words with a hole between them": ['<p style="position:absolute;left:200px;top:300px;font-size:40px">Two of these stay together</p>', torn("Two of", " "), [/pulled apart/, /“of”/]],
  "a word of another direction torn off": ['<p style="position:absolute;left:200px;top:300px;font-size:40px">TLV (תל אביב)</p>', torn("TLV ", "("), [/pulled apart/, /“TLV”/]],
  "a gradient that fits its words, not their line": [`<p style="position:absolute;left:200px;top:300px;font:700 96px Arial">We grow <span style="${ramp}">fast</span></p>`,
    (xml) => xml.replace(/(<a:gs pos=")[1-9]\d{4}(">(?:(?!<\/a:gs>).)*<\/a:gs><a:gs pos="100000")/gs, "$10$2"), [/Words in another color/, /“fast”/]],
  "a list's marks nobody sees": [`<style>.red ::marker { color: #d00000 }</style><ul class="red" style="position:absolute;left:200px;top:300px;font-size:60px;list-style:square"><li>Boil water</li></ul>`,
    (xml) => xml.replace(/<a:buClr>.*?<\/a:buClr>/gs, '<a:buClr><a:srgbClr val="FFFFFF"/></a:buClr>'), [/Words hidden/, /“▪”/]],
  "a frame gone pale": [`<div style="${card};border:4px solid #14213d">Inside a line</div>`, recolor("tx2", "D0D4DA"), [/missing/, /\(7\d\d×30\d\), only thin lines of it/]],
  "a letter cut in half": ['<p style="position:absolute;left:200px;top:300px;margin:0;font:700 300px/1 Arial">09</p>',
    (xml) => xml.replace("</p:spTree>", covering(200, 490, 400, 110, "FFFFFF")), [/cut off/, /“09”/]],
  "a list's numbers out of their panel": [`<div style="${card};background:#14213d;color:white"><ol style="margin:0;padding-left:40px"><li>Boil water</li><li>Add salt</li></ol></div>`,
    (xml) => xml.replace(/indent="-\d+"/g, `indent="-${190 * 6350}"`), [/Words hidden/, /“1\.”/, /“2\.”/]],
  "a card three pixels to the right": [`<div style="${card};background:#14213d;color:white">Hardly moved</div>`,
    (xml) => xml.replace(/<a:off x="(\d+)"/g, (_, x) => `<a:off x="${+x + 3 * 6350}"`), null],
  "large letters close above a line, hung a little askew": ['<div style="position:absolute;left:200px;top:300px;font:800 132px/.85 Arial">2026<div style="font:800 42px/1 Arial">14 MAGGIO</div></div>',
    (xml) => xml.replace(/<a:xfrm><a:off x="(\d+)" y="(\d+)"/g, (_, x, y) => `<a:xfrm rot="60000"><a:off x="${x}" y="${+y + 5 * 6350}"`), null],
  "something the check does not know": ['<p style="position:absolute;left:200px;top:300px;font-size:40px">Plain words</p>',
    (xml) => xml.replace("</p:spTree>", `${covering(1500, 900, 10, 10, "FFFFFF").replace("</p:spPr>", "<a:effectLst><a:glow/></a:effectLst></p:spPr>")}`), [/Not compared: glow/]],
};

let folder, views, file, report;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "deck-studio-compare-"));
  const [css, js] = await Promise.all(["deck-stage.css", "deck-stage.js"].map((name) => readFile(join(root, "runtime", name), "utf8")));
  const slides = Object.values(cases).map(([html]) => html);
  // Lines PowerPoint draws by rules of its own: gradients that start again, colored lines through words, two directions in one line, a small raised figure
  slides.push(`<h2 style="position:absolute;left:200px;top:100px;width:600px;margin:0;font:700 96px/1.1 Arial;${ramp}">Every line starts anew</h2>
    <p style="position:absolute;left:200px;top:400px;font-size:40px">Was <s style="text-decoration-color:#e0a800">CANCELLED</s>, now on<sup>1</sup></p>
    <p style="position:absolute;left:200px;top:500px;font-size:40px">Ward مرحبا بكم open, שלום too</p>`);
  // Numbers that keep their order between Arabic words, and an arrowhead wider than its gradient line
  slides.push('<p dir="rtl" lang="ar" style="position:absolute;left:200px;top:300px;font-size:40px">نمو <bdi dir="ltr">+18.5%</bdi> على مدار 24/7، SpO₂ &lt; 94%</p>' +
    '<p dir="ltr" lang="ar" style="position:absolute;left:200px;top:400px;font-size:40px">B-407 (عائلي)</p>');
  slides.push(`<svg style="position:absolute;left:200px;top:300px" width="600" height="300"><defs><linearGradient id="fade"><stop stop-color="#14213d"/><stop offset="1" stop-color="#e76f51"/></linearGradient>
    <marker id="head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 1L10 5L0 9z" fill="#c1121f"/></marker></defs>
    <path d="M20 40C200 40 200 200 400 200" fill="none" stroke="url(#fade)" stroke-width="6" marker-end="url(#head)"/></svg>`);
  // Two shadows, of which the export says that it keeps one
  slides.push(`<div style="${card};background:#fff;box-shadow:0 0 60px #14213d, 40px 60px 0 #e76f51">Twice shaded</div>`);
  const deck = join(folder, "deck.html");
  await writeFile(deck, `<!doctype html><html lang="en"><meta charset="utf-8"><title>Comparison</title><style>${css} .slide { background: #fff; color: #111; font-family: Arial; transition: none }</style>
    <body data-web-slides-studio><main class="deck-viewport"><div class="deck-stage">${slides.map((html) => `<section class="slide">${html}</section>`).join("")}</div></main><script>${js}</script></body></html>`);
  const exported = promisify(execFile)(process.execPath, [script("export_pptx.mjs"), deck, join(folder, "deck.pptx")], { maxBuffer: 1 << 24 });
  views = [];
  await captureDeck(deck, DESKTOP, "pptx", async (page, total, settled) => {
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < total; i++) views.push(await view(page, await settled(i), await snapshot(cdp, i)));
  });
  report = JSON.parse((await exported).stdout);
  file = await readFile(join(folder, "deck.pptx"));
});
after(() => rm(folder, { recursive: true, force: true }));

test("a faithful export gets no notes, and a loss already admitted is confirmed there", () => {
  assert.equal(report.compared, true);
  const [last, ...others] = report.slides.toReversed();
  const [arrow, arabic, ...rest] = others;
  const notesOf = (slide) => slide.notes.map(({ what }) => what).filter((what) => !what.startsWith("The browser ")); // on this computer's typefaces
  assert.deepEqual(notesOf(arrow), ["patterned stroke"]);
  assert.deepEqual(notesOf(arabic), ["Mixed reading directions"]);
  assert.deepEqual(rest.flatMap(notesOf), []);
  assert.equal(last.notes.length, 1);
  assert.match(last.notes[0].what, /several shadows/);
  assert.match(last.notes[0].seen.join("\n"), /PowerPoint: <div> "Twice shaded" at/);
});

test("each kind of damage is named with its element and place, and only that", async (t) => {
  const zip = await JSZip.loadAsync(file);
  for (const [i, [name, [, damage]]] of Object.entries(cases).entries()) {
    const path = `ppt/slides/slide${i + 1}.xml`;
    const xml = await zip.file(path).async("string");
    const damaged = damage(xml);
    assert.notEqual(damaged, xml, name);
    zip.file(path, damaged);
  }
  const notes = (await compare(views, await zip.generateAsync({ type: "nodebuffer" }))).map((slide) => slide.notes);
  for (const [i, [name, [, , expected]]] of Object.entries(cases).entries()) await t.test(name, () => {
    const said = notes[i].map(({ what, elements }) => [what, ...elements].join("\n")).join("\n");
    if (!expected) return assert.equal(said, "");
    for (const words of expected) assert.match(said, words);
  });
});
