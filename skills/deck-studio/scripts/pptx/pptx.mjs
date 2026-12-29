// Writes the objects page.js found as a PowerPoint file. Units come in as slide pixels (1920 x 1080 = 13.33 x 7.5 in).
import JSZip from "jszip";
import { LINE, seatOf } from "./fonts.mjs";
import { chartParts } from "./chart.mjs";
import { attrs, esc, XML, xml } from "./xml.mjs";
import { unsealed } from "../proof_identity.mjs";

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const NS = [
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"',
].join(" ");
const emu = (px) => Math.round(px * 6350);
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
const angle = (degrees) => ((Math.round(degrees * 60000) % 21600000) + 21600000) % 21600000;
// Things PowerPoint added to the format later travel in an extension list, under the id it knows them by.
const extension = (uri, body) => `<a:extLst><a:ext uri="${uri}">${body}</a:ext></a:extLst>`;
const microsoft = (prefix, name) => `xmlns:${prefix}="http://schemas.microsoft.com/office/drawing/${name}"`;

/** A BCP 47 tag with the region Office expects: "it" is "it-IT". */
const locale = (tag) => {
  try {
    const { language, region } = new Intl.Locale(tag).maximize();
    return `${language}-${region}`;
  } catch {
    return "en-US";
  }
};

export async function writeDeck({ title, lang, slides, media, fonts }) {
  const { nameOf } = fonts;
  const zip = new JSZip();
  const put = (path, body, options) => zip.file(path, body, { createFolders: false, ...options });
  const types = new Map();
  const overrides = [];
  const look = palette(slides, nameOf);
  const part = (path, body, type) => {
    put(path, body);
    if (type) overrides.push([path, type]);
  };
  const link = ([Id, type, Target, outside]) => {
    const Type = type.includes("/") ? type : REL + type;
    return `<Relationship${attrs({ Id, Type, Target, TargetMode: outside && "External" })}/>`;
  };
  const relations = (path, list) =>
    put(
      path.replace(/([^/]+)$/, "_rels/$1.rels"),
      xml`
        ${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        ${list.map(link).join("")}
        </Relationships>
      `,
    );
  const office = (kind) => `application/vnd.openxmlformats-officedocument.${kind}+xml`;
  const slide = (kind) => office(`presentationml.${kind}`);
  for (const [name, bytes] of media) {
    put(`ppt/media/${name}`, bytes, { compression: /\.png$/.test(name) ? "DEFLATE" : "STORE" });
    types.set(
      name.split(".").pop(),
      { png: "image/png", jpg: "image/jpeg", gif: "image/gif" }[name.split(".").pop()],
    );
  }

  const deck = [
    ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
    ["rId2", "theme", "theme/theme1.xml"],
  ];
  const spoken = slides.some((s) => s.speech.length);
  let charts = 0;
  slides.forEach((s, i) => {
    const n = i + 1;
    const path = `ppt/slides/slide${n}.xml`;
    const rels = [["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]];
    const relate = (type, target, outside) => {
      const same = rels.find((r) => r[1] === type && r[2] === target);
      if (same) return same[0];
      rels.push([`rId${rels.length + 1}`, type, target, outside]);
      return `rId${rels.length}`;
    };
    const chart = (item) => {
      const id = ++charts;
      const parts = chartParts(item, look, nameOf, locale(item.run.lang ?? s.lang));
      part(`ppt/charts/chart${id}.xml`, parts.xml, office("drawingml.chart"));
      put(`ppt/embeddings/chart${id}.xlsx`, parts.workbook);
      types.set("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      relations(`ppt/charts/chart${id}.xml`, [["rId1", "package", `../embeddings/chart${id}.xlsx`]]);
      return relate("chart", `../charts/chart${id}.xml`);
    };
    part(
      path,
      xml`
        ${XML}<p:sld ${NS}>${slideBody(s, { look, nameOf, relate, chart, slides: slides.length })}<p:clrMapOvr>
        <a:masterClrMapping/></p:clrMapOvr></p:sld>
      `,
      slide("slide"),
    );
    if (s.speech.length) {
      relate("notesSlide", `../notesSlides/notesSlide${n}.xml`);
      const text = s.speech
        .map((line) => `<a:p><a:r><a:rPr lang="${locale(s.lang)}"/><a:t>${esc(line)}</a:t></a:r></a:p>`)
        .join("");
      part(
        `ppt/notesSlides/notesSlide${n}.xml`,
        xml`
          ${XML}<p:notes ${NS}>
          ${tree(holder(2, "Slide", '<p:ph type="sldImg"/>') + holder(3, "Notes", '<p:ph type="body" idx="1"/>', text))}
          <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>
        `,
        slide("notesSlide"),
      );
      relations(`ppt/notesSlides/notesSlide${n}.xml`, [
        ["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"],
        ["rId2", "slide", `../slides/slide${n}.xml`],
      ]);
    }
    relations(path, rels);
    deck.push([`rId${100 + n}`, "slide", `slides/slide${n}.xml`]);
  });

  const colorMap = (dark) => {
    const same = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
    const [bg, tx] = dark ? ["dk", "lt"] : ["lt", "dk"];
    const map = { bg1: `${bg}1`, tx1: `${tx}1`, bg2: `${bg}2`, tx2: `${tx}2` };
    for (const name of same) map[name] = name;
    return `<p:clrMap${attrs(map)}/>`;
  };
  const face = look.title;
  const words = (name) =>
    `<a:latin typeface="${esc(name)}"/><a:ea typeface="${esc(name)}"/><a:cs typeface="${esc(name)}"/>`;
  const theme = xml`
    ${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${esc(title)}">
    <a:themeElements><a:clrScheme name="Deck">
    ${[...look.scheme].map(([k, hex]) => `<a:${k}><a:srgbClr val="${hex}"/></a:${k}>`).join("")}</a:clrScheme>
    <a:fontScheme name="Deck"><a:majorFont>${words(look.titleFace)}</a:majorFont><a:minorFont>
    ${words(look.bodyFace)}</a:minorFont></a:fontScheme><a:fmtScheme name="Deck"><a:fillStyleLst>
    ${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>
    ${'<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst>
    <a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst>
    <a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst>
    </a:fmtScheme></a:themeElements></a:theme>
  `;
  const ink = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>';
  const level = (size, font) =>
    xml`
      <a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="${look.spacing}"/></a:lnSpc><a:buNone/>
      <a:defRPr sz="${Math.max(100, size)}" kern="1200">
      ${ink}${["latin", "ea", "cs"].map((script) => `<a:${script} typeface="+${font}-${{ latin: "lt", ea: "ea", cs: "cs" }[script]}"/>`).join("")}
      </a:defRPr></a:lvl1pPr>
    `;
  const place = (x, y, w, h) =>
    `<a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`;
  const prompt = (text) => `<a:p><a:r><a:rPr lang="${locale(lang)}"/><a:t>${text}</a:t></a:r></a:p>`;
  const heading = holder(2, "Title", '<p:ph type="title"/>', prompt("Title"), place(face.x, face.y, face.w, face.h));
  const bodyBox = holder(
    3,
    "Text",
    '<p:ph type="body" idx="1"/>',
    prompt("Text"),
    face.y > 1080 - face.y - face.h
      ? place(face.x, 60, face.w, face.y - 120)
      : place(face.x, face.y + face.h + 60, face.w, 960 - face.y - face.h),
  );
  part("ppt/theme/theme1.xml", theme, office("theme"));
  part(
    "ppt/slideMasters/slideMaster1.xml",
    xml`
      ${XML}<p:sldMaster ${NS}>
      ${tree(heading + bodyBox, `<p:bg><p:bgPr>${paint(look.background, look)}<a:effectLst/></p:bgPr></p:bg>`)}
      ${colorMap(look.dark)}
      <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/>
      </p:sldLayoutIdLst><p:txStyles><p:titleStyle>${level(Math.round(face.size * 50), "mj")}</p:titleStyle>
      <p:bodyStyle>${level(2400, "mn")}</p:bodyStyle><p:otherStyle>${level(1800, "mn")}</p:otherStyle>
      </p:txStyles></p:sldMaster>
    `,
    slide("slideMaster"),
  );
  relations("ppt/slideMasters/slideMaster1.xml", [
    ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
    ["rId2", "slideLayout", "../slideLayouts/slideLayout2.xml"],
    ["rId3", "theme", "../theme/theme1.xml"],
  ]);
  [
    ["titleOnly", "Title", heading],
    ["obj", "Title and text", heading + bodyBox],
  ].forEach(([type, name, body], i) => {
    part(
      `ppt/slideLayouts/slideLayout${i + 1}.xml`,
      xml`
        ${XML}<p:sldLayout ${NS} type="${type}" preserve="1">
        ${tree(body).replace("<p:cSld>", `<p:cSld name="${name}">`)}<p:clrMapOvr><a:masterClrMapping/>
        </p:clrMapOvr></p:sldLayout>
      `,
      slide("slideLayout"),
    );
    relations(`ppt/slideLayouts/slideLayout${i + 1}.xml`, [
      ["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"],
    ]);
  });
  if (spoken) {
    part("ppt/theme/theme2.xml", theme, office("theme"));
    part(
      "ppt/notesMasters/notesMaster1.xml",
      xml`
        ${XML}<p:notesMaster ${NS}>
        ${tree(holder(2, "Slide", '<p:ph type="sldImg"/>', undefined, place(140, 140, 800, 450)) + holder(3, "Notes", '<p:ph type="body" idx="1"/>', prompt("Notes"), place(108, 684, 864, 800)))}
        ${colorMap(false)}
        <p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="000000"/></a:solidFill>
        <a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>
      `,
      slide("notesMaster"),
    );
    relations("ppt/notesMasters/notesMaster1.xml", [["rId1", "theme", "../theme/theme2.xml"]]);
    deck.push(["rId3", "notesMaster", "notesMasters/notesMaster1.xml"]);
  }

  // Fonts: one entry a typeface, one part a face. Without embedTrueTypeFonts PowerPoint ignores them all.
  const families = Map.groupBy(fonts.embedded, (font) => font.typeface);
  let number = 0;
  if (families.size) types.set("fntdata", "application/x-fontdata");
  const embedded = [...families]
    .map(
      ([typeface, faces]) =>
        `<p:embeddedFont><p:font typeface="${esc(typeface)}"/>${["regular", "bold", "italic", "boldItalic"]
          .map((slot) => {
            const font = faces.find((f) => f.slot === slot);
            if (!font) return "";
            put(`ppt/fonts/font${++number}.fntdata`, font.data);
            deck.push([`rId${2000 + number}`, "font", `fonts/font${number}.fntdata`]);
            return `<p:${slot} r:id="rId${2000 + number}"/>`;
          })
          .join("")}</p:embeddedFont>`,
    )
    .join("");
  part(
    "ppt/presentation.xml",
    xml`
      ${XML}<p:presentation ${NS}${families.size ? ' embedTrueTypeFonts="1"' : ""}><p:sldMasterIdLst>
      <p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
      ${spoken ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId3"/></p:notesMasterIdLst>' : ""}<p:sldIdLst>
      ${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${101 + i}"/>`).join("")}</p:sldIdLst>
      <p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>
      ${embedded && `<p:embeddedFontLst>${embedded}</p:embeddedFontLst>`}</p:presentation>
    `,
    slide("presentation.main"),
  );
  relations("ppt/presentation.xml", deck);
  part(
    "docProps/core.xml",
    xml`
      ${XML}
      <cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:creator>Deck Studio</dc:creator><dc:title>${esc(title)}</dc:title><dc:language>${locale(lang)}</dc:language></cp:coreProperties>
    `,
    "application/vnd.openxmlformats-package.core-properties+xml",
  );
  put(
    "_rels/.rels",
    xml`
      ${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="${REL}officeDocument" Target="ppt/presentation.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
      </Relationships>
    `,
  );
  put(
    "[Content_Types].xml",
    xml`
      ${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      ${[...types].map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`).join("")}
      ${overrides.map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`).join("")}
      </Types>
    `,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", comment: unsealed });
}

const tree = (shapes, background = "") =>
  xml`
    <p:cSld>${background}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/>
    </a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld>
  `;
const holder = (id, name, ph, text, place = "") =>
  xml`
    <p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr>
    <a:spLocks noGrp="1"${ph.includes("sldImg") ? ' noRot="1" noChangeAspect="1"' : ""}/></p:cNvSpPr><p:nvPr>
    ${ph}</p:nvPr></p:nvSpPr><p:spPr>${place}${place && '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'}
    </p:spPr>
    ${text === undefined ? "" : `<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/>${text}</p:txBody>`}
    </p:sp>
  `;

// ---------- one slide ----------

function slideBody(s, deck) {
  const { look, nameOf, relate } = deck;
  let id = 1;
  let hasTitle = false;
  const counts = {};
  const name = (kind) => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    return `${kind} ${counts[kind]}`;
  };
  const click = ({ href, element } = {}) => {
    const to = /^#slide-(\d+)$/.exec(href ?? "")?.[1];
    if (!href) return "";
    const url = /^(https?:\/\/|mailto:)/i.test(href) && URL.canParse(href) && new URL(href);
    if (!(to > 0 && to <= deck.slides) && !url?.pathname) {
      const what = "A link with no portable destination";
      const prior = s.notes.find((n) => n.what === what);
      if (!prior) s.notes.push({ what, how: "Only web, email and slide links are kept", elements: [element] });
      else if (!prior.elements.includes(element)) prior.elements.push(element);
      return "";
    }
    return to
      ? `<a:hlinkClick r:id="${relate("slide", `slide${+to}.xml`)}" action="ppaction://hlinksldjump"`
      : `<a:hlinkClick r:id="${relate("hyperlink", url.href.replaceAll(" ", "%20"), true)}"`;
  };
  // Drawn things without a description are marked decorative, so a screen reader passes over them.
  const identity = (label, item) => {
    const link = click(item.link);
    const alt = item.alt || undefined;
    const decorative = `<adec:decorative ${microsoft("adec", "2017/decorative")} val="1"/>`;
    const extra = alt || item.words ? "" : extension("{C183D7F6-B498-43B3-948B-1728B52AA6E4}", decorative);
    return `<p:cNvPr${attrs({ id: ++id, name: label, descr: alt })}>${link && `${link}/>`}${extra}</p:cNvPr>`;
  };
  const place = (item, tag = "a:xfrm", inner = "") => {
    let { x, y, w, h } = item;
    if (item.turn) {
      // PowerPoint turns a shape around its own middle
      const t = (item.turn.angle * Math.PI) / 180;
      const dx = x + w / 2 - item.turn.x;
      const dy = y + h / 2 - item.turn.y;
      x = item.turn.x + dx * Math.cos(t) - dy * Math.sin(t) - w / 2;
      y = item.turn.y + dx * Math.sin(t) + dy * Math.cos(t) - h / 2;
    }
    const flip = item.flip ?? "";
    const turned = {
      rot: item.turn && angle(item.turn.angle),
      flipH: flip.includes("h") && 1,
      flipV: flip.includes("v") && 1,
    };
    return xml`
      <${tag}${attrs(turned)}>
      <a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/>${inner}</${tag}>
    `;
  };
  const picture = (image) =>
    xml`
      <a:blip r:embed="${relate("image", `../media/${image.media}`)}">
      ${image.alpha < 1 ? `<a:alphaModFix amt="${Math.round(image.alpha * 1e5)}"/>` : ""}
      </a:blip>
    `;
  const fill = (f) =>
    f?.media
      ? `<a:blipFill rotWithShape="1">${picture(f)}<a:stretch><a:fillRect/></a:stretch></a:blipFill>`
      : paint(f, look);
  const words = (text, frame) => {
    const seated = seat(text, frame, nameOf);
    return { ...seated, xml: paragraphs(text, { look, nameOf, click, lang: s.lang }, frame?.row !== undefined) };
  };

  const write = (item) => {
    if (item.kind === "group") {
      const { x, y, w, h } = item;
      const inner = `<a:chOff x="${emu(x)}" y="${emu(y)}"/><a:chExt cx="${emu(w)}" cy="${emu(h)}"/>`;
      return xml`
        <p:grpSp><p:nvGrpSpPr>${identity(name("Drawing"), item)}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr>${place(item, "a:xfrm", inner)}</p:grpSpPr>
        ${item.items.map((child) => write({ ...child, words: child.words || !child.text })).join("")}</p:grpSp>
      `;
    }
    if (item.kind === "picture") {
      const [l, t, r, b] = (item.crop ?? []).map((part) => Math.round(part * 1e5) || undefined);
      return xml`
        <p:pic><p:nvPicPr>${identity(name("Picture"), item)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/>
        </p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill>
        ${picture({ ...item.image, alpha: item.alpha })}
        ${item.crop ? `<a:srcRect${attrs({ l, t, r, b })}/>` : ""}
        <a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>
        ${place(item)}${shapeOf({ preset: "rect", ...item })}${shadowXml(item.shadow, item, look)}</p:spPr></p:pic>
      `;
    }
    if (item.kind === "chart")
      return xml`
        <p:graphicFrame><p:nvGraphicFramePr>${identity(name("Chart"), item)}<p:cNvGraphicFramePr/><p:nvPr/>
        </p:nvGraphicFramePr>${place(item, "p:xfrm")}<a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
        <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${deck.chart(item)}"/>
        </a:graphicData></a:graphic></p:graphicFrame>
      `;
    if (item.kind === "table")
      return xml`
        <p:graphicFrame><p:nvGraphicFramePr>${identity(name("Table"), { ...item, words: true })}
        <p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/>
        </p:nvGraphicFramePr>${place(item, "p:xfrm")}<a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
        ${tableXml(item, words, fill, look)}</a:graphicData></a:graphic></p:graphicFrame>
      `;
    const text = item.kind === "text" ? item : item.text;
    const seated = text && words(text, item.kind === "text" ? null : inner(item));
    if (seated && !seated.fits)
      return write({ ...item, text: undefined }) + write({ ...text, turn: item.turn, link: item.link });
    if (item.kind === "text") Object.assign(item, { x: seated.x, y: seated.y, w: seated.w, h: seated.h });
    const title = text?.title && !hasTitle;
    if (title) hasTitle = true;
    const label = title ? "Title" : name(item.kind === "text" ? "Text" : "Shape");
    if (text) item.words = true;
    if (text && !item.link && text.wholeLink) item.link = text.wholeLink;
    return xml`
      <p:sp><p:nvSpPr>${identity(label, item)}<p:cNvSpPr${item.kind === "text" && !title ? ' txBox="1"' : ""}>
      ${title ? '<a:spLocks noGrp="1"/>' : ""}</p:cNvSpPr><p:nvPr>${title ? '<p:ph type="title"/>' : ""}
      </p:nvPr></p:nvSpPr><p:spPr>
      ${place(item)}${shapeOf({ preset: "rect", ...item })}${fill(item.fill)}${lineXml(item.line, look)}${shadowXml(item.shadow, item, look)}
      </p:spPr>${seated ? `<p:txBody>${seated.body}<a:lstStyle/>${seated.xml}</p:txBody>` : ""}</p:sp>
    `;
  };
  // A slide whose heading is not on it still gets a title, above the slide, for the outline and for screen readers.
  const hidden = s.titled
    ? ""
    : holder(
        ++id,
        "Title",
        '<p:ph type="title"/>',
        `<a:p><a:r><a:rPr lang="${locale(s.lang)}" sz="2400"/><a:t>${esc(s.title)}</a:t></a:r></a:p>`,
        `<a:xfrm><a:off x="0" y="${emu(-120)}"/><a:ext cx="${emu(1920)}" cy="${emu(80)}"/></a:xfrm>`,
      );
  return tree(
    hidden + s.items.map(write).join(""),
    `<p:bg><p:bgPr>${fill(s.background)}<a:effectLst/></p:bgPr></p:bg>`,
  );
}

// ---------- paint ----------

function tint({ hex, a = 1 }, look) {
  const theme = look.names.get(hex);
  const alpha = a < 1 ? `<a:alpha val="${Math.round(a * 1e5)}"/>` : "";
  return theme ? `<a:schemeClr val="${theme}">${alpha}</a:schemeClr>` : `<a:srgbClr val="${hex}">${alpha}</a:srgbClr>`;
}
function paint(fill, look) {
  if (!fill) return "<a:noFill/>";
  if (!fill.stops) return `<a:solidFill>${tint(fill, look)}</a:solidFill>`;
  // Office stretches the outer stops to the ends. CSS extends their colors.
  const stops = [...fill.stops];
  if (stops[0].at > 0) stops.unshift({ ...stops[0], at: 0 });
  if (stops.at(-1).at < 1) stops.push({ ...stops.at(-1), at: 1 });
  // PowerPoint mixes two colors as light, which looks paler. With a third between them it mixes as the browser does.
  if (stops.length === 2 && stops[0].hex !== stops[1].hex) {
    const [a, b] = stops;
    const [of, to] = [a.a ?? 1, b.a ?? 1];
    const mixed = [0, 2, 4].map((i) => (parseInt(a.hex.slice(i, i + 2), 16) * of + parseInt(b.hex.slice(i, i + 2), 16) * to) / (of + to || 1));
    const hex = mixed.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
    stops.splice(1, 0, { hex, a: (of + to) / 2, at: (a.at + b.at) / 2 });
  }
  // PowerPoint can discard stops in the same tenth of a percent, turning
  // a sharp cut into a long fade. Center the smallest reliable step on it.
  const step = Math.min(100, Math.floor(100000 / (stops.length - 1)));
  let last = -step;
  const colors = stops.map((stop, i) => {
    const center = stops[i + 1]?.at === stop.at ? step / 2 : 0;
    last = clamp(Math.round(stop.at * 1e5 - center), last + step, 100000 - (stops.length - 1 - i) * step);
    return `<a:gs pos="${last}">${tint(stop, look)}</a:gs>`;
  });
  return xml`
    <a:gradFill rotWithShape="1"><a:gsLst>
    ${colors.join("")}
    </a:gsLst><a:lin ang="${angle(fill.angle)}" scaled="0"/></a:gradFill>
  `;
}
function lineXml(line, look, tag = "a:ln") {
  if (!line) return tag === "a:ln" ? "<a:ln><a:noFill/></a:ln>" : `<${tag} w="0"><a:noFill/></${tag}>`;
  const { dash } = line;
  let runs = Array.isArray(dash) ? dash : dash === "dash" ? (line.w < 3 ? [3, 2] : [2, 1]) : [];
  if (runs.length % 2) runs = [...runs, ...runs];
  const long = (run) => Math.max(1000, Math.round(run * 1e5));
  let dashes = dash === "dot" ? '<a:prstDash val="sysDot"/>' : "";
  for (let i = 0; i < runs.length; i += 2) dashes += `<a:ds d="${long(runs[i])}" sp="${long(runs[i + 1])}"/>`;
  if (runs.length) dashes = `<a:custDash>${dashes}</a:custDash>`;
  const joins = { round: "<a:round/>", bevel: "<a:bevel/>" };
  const join = tag === "a:ln" ? (joins[line.join] ?? '<a:miter lim="800000"/>') : "";
  const pen = { w: emu(line.w), cap: dash === "dot" ? "rnd" : (line.cap ?? "flat"), cmpd: dash === "double" && "dbl" };
  return `<${tag}${attrs(pen)}>${paint(line.color, look)}${dashes}${join}</${tag}>`;
}
function shadowXml(shadow, item, look) {
  if (!shadow) return "";
  const cast = {
    blurRad: emu(shadow.blur),
    dist: emu(Math.hypot(shadow.x, shadow.y)),
    dir: angle((Math.atan2(shadow.y, shadow.x) * 180) / Math.PI),
  };
  const kind = shadow.inner ? "a:innerShdw" : "a:outerShdw";
  if (!shadow.inner) {
    const grown = (side) => Math.max(0, Math.round((1 + (2 * shadow.spread) / Math.max(1, side)) * 1e5));
    if (shadow.spread) Object.assign(cast, { sx: grown(item.w), sy: grown(item.h) });
    Object.assign(cast, { algn: "ctr", rotWithShape: 0 });
  }
  return `<a:effectLst><${kind}${attrs(cast)}>${tint(shadow, look)}</${kind}></a:effectLst>`;
}
function shapeOf({ x, y, w, h, preset, adjust, paths }) {
  if (!paths)
    return xml`
      <a:prstGeom prst="${preset}"><a:avLst>
      ${adjust ? `<a:gd name="adj" fmla="val ${Math.round(adjust * 1e5)}"/>` : ""}</a:avLst></a:prstGeom>
    `;
  const width = Math.max(1, emu(w));
  const height = Math.max(1, emu(h));
  const point = (px, py) => `<a:pt x="${emu(px - x)}" y="${emu(py - y)}"/>`;
  const step = ([c, ...p]) =>
    ({
      M: () => `<a:moveTo>${point(...p)}</a:moveTo>`,
      L: () => `<a:lnTo>${point(...p)}</a:lnTo>`,
      Z: () => "<a:close/>",
      C: () => `<a:cubicBezTo>${point(p[0], p[1])}${point(p[2], p[3])}${point(p[4], p[5])}</a:cubicBezTo>`,
      O: () =>
        xml`
          <a:moveTo>${point(p[0], p[1] + p[3] / 2)}</a:moveTo>
          <a:arcTo wR="${emu(p[2] / 2)}" hR="${emu(p[3] / 2)}" stAng="10800000" swAng="21600000"/><a:close/>
        `,
    })[c]();
  return xml`
    <a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>
    ${paths.map((path) => `<a:path w="${width}" h="${height}">${path.map(step).join("")}</a:path>`).join("")}
    </a:pathLst></a:custGeom>
  `;
}

// The part of a shape PowerPoint lets text into: round ones keep it off their corners.
function inner(item) {
  const by =
    item.preset === "ellipse"
      ? [item.w, item.h].map((v) => v * 0.14645)
      : Array(2).fill(item.adjust ? 0.29289 * item.adjust * Math.min(item.w, item.h) : 0);
  return { x: item.x + by[0], y: item.y + by[1], w: item.w - 2 * by[0], h: item.h - 2 * by[1] };
}

// ---------- text ----------

// Where PowerPoint puts a text box so each baseline lands where the browser drew it, wrapping where the
// browser wrapped. `frame` is the shape or cell the text sits in; without one the text gets its own box.
function seat(text, frame, nameOf) {
  let height = 0;
  let above = 0;
  text.paragraphs.forEach((p, i) => {
    // The spacing that puts each baseline where the browser did: a quarter of a line lies below its baseline, the rest above.
    const { sizes } = p;
    const [size] = sizes;
    const share = seatOf(1);
    const font = nameOf(p.runs.find((run) => !run.stop)?.font);
    const single = LINE * size;
    const spans = sizes.slice(1).reduce((sum, s, j) => sum + LINE * (share * s + (1 - share) * sizes[j]), 0);
    p.spacing = spans && p.last > p.base ? (p.last - p.base) / spans : p.leading > 1.9 * size ? 1 : p.leading / single;
    p.spacing = Math.round(p.spacing * 1000) / 1000;
    p.step = p.spacing * single;
    // PowerPoint keeps a font's descent under a line until that would lift it past three quarters of the pitch.
    p.rise = Math.max(seatOf(p.step), font?.embedded || p.step > single * 1.001 ? 0 : p.step - p.descent);
    p.over = p.base - (p.leading + p.ascent - p.descent) / 2;
    p.under = p.last + (p.leading - p.ascent + p.descent) / 2;
    if (i && p.base - p.rise < above && sizes.length === 1) {
      p.rise = Math.max(0, p.base - above);
      p.step = p.rise / share;
      p.spacing = p.step / single;
    } // set closer than its own spacing allows
    p.before = i ? Math.max(0, p.base - p.rise - above) : 0;
    above = p.last + ((p.step - p.rise) * sizes.at(-1)) / size;
    height += p.before + sizes.reduce((sum, s) => sum + p.spacing * LINE * s, 0);
  });
  const first = text.paragraphs[0];
  const top = first.base - first.rise;
  const { left, right } = text.sides;
  const aligned = first.align;

  // Any width between `least` and `most` breaks the lines as the browser did. A line that just fits gets a little room, and doesn't wrap.
  let { least, most } = text;
  let wide = right - left;
  let wrap = true;
  if (text.paragraphs.some((p) => p.runs.some((run) => run.caps === "small"))) least *= 1.15; // PowerPoint's small capitals are larger than the browser's
  // Spread lines reach both edges of their box, so it keeps its width. Freezing their breaks would stop the spreading.
  const spread = most < Infinity && text.paragraphs.some((p) => p.align === "just");
  if (!spread && most < least * 1.02) {
    // When the tolerance is narrower than Office's advances, keep the browser's
    // breaks. Never freeze a bidi paragraph or split a word at a discretionary wrap.
    for (const p of text.paragraphs)
      p.fixed = !p.rtl && !p.runs.some((run) => /(?<! )\u2028/.test(run.text));
    most = Infinity;
  }
  if (most === Infinity) {
    if (wide < least * 1.02 + 1) {
      wrap = text.paragraphs.some((p) => p.fixed === false);
      wide = Math.max(wide, least * 1.02 + 1);
    }
  } else {
    const room = Math.min(least * (spread ? 0.003 : 0.02), (most - least) / 2);
    wide = clamp(wide, least + room, most - room);
  }
  const x = aligned === "r" ? right - wide : aligned === "ctr" ? (left + right - wide) / 2 : left;

  const outer = frame ?? { x, y: text.sides.top, w: wide, h: text.sides.bottom - text.sides.top };
  const bottom = outer.y + outer.h;
  const over = first.over - outer.y;
  const under = bottom - text.paragraphs.at(-1).under;
  const even = Math.abs(over - under) <= Math.max(2.5, 0.02 * outer.h);
  const anchor = even && (over > 2 || frame) ? "ctr" : over > under + 3 && over > first.step / 2 ? "b" : "t";
  let place;
  let insets = [0, 0, 0, 0];
  let fits = true;
  if (frame) {
    // Text may run closer to one edge than PowerPoint lets it, as in a circle; then it takes only the room its lines need.
    let start = x - outer.x;
    let end = outer.x + outer.w - x - wide;
    const spare = wide - least * 1.02 - 1;
    const lack = aligned === "ctr" ? 2 * Math.max(-start, -end) : aligned === "r" ? -start : -end;
    if (lack > 0 && lack < spare) {
      if (aligned !== "r") end += aligned === "ctr" ? lack / 2 : lack;
      if (aligned !== "l") start += aligned === "ctr" ? lack / 2 : lack;
    }
    // Centered text is moved off the middle by half the difference between its insets, so it only ever needs one of them.
    const shift = 2 * (top + height / 2 - outer.y - outer.h / 2);
    const [above, below] =
      anchor === "ctr" ? [shift, -shift] : anchor === "t" ? [top - outer.y, 0] : [0, bottom - top - height];
    fits =
      (Math.min(start, end) > -1.5 || (!wrap && aligned === "ctr" && Math.abs(start - end) < 3)) &&
      (anchor === "ctr" || Math.min(above, below) > -1.5);
    insets = [start, above, end, below].map((v) => Math.max(0, v));
    place = {};
  } else if (anchor === "ctr") place = { x, y: top + height / 2 - outer.h / 2, w: wide, h: outer.h };
  else if (anchor === "b") place = { x, y: outer.y, w: wide, h: top + height - outer.y };
  else place = { x, y: top, w: wide, h: height };
  const [l, t, r, b] = insets.map(emu);
  const fit = !frame && anchor === "t" ? "<a:spAutoFit/>" : "";
  return {
    ...place,
    fits,
    insets,
    anchor,
    body: xml`
      <a:bodyPr wrap="${wrap ? "square" : "none"}" lIns="${l}" tIns="${t}" rIns="${r}" bIns="${b}" rtlCol="0" anchor="${anchor}">
      ${fit || "<a:noAutofit/>"}</a:bodyPr>
    `,
  };
}

const UNDERLINES = { solid: "sng", double: "dbl", dotted: "dotted", dashed: "dash", wavy: "wavy" };
// Keeps a link in the color of its text rather than the theme's link color.
const OWN_COLOR = extension(
  "{A12FA001-AC4F-418D-AE19-62706E023703}",
  `<ahyp:hlinkClr ${microsoft("ahyp", "2018/hyperlinkcolor")} val="tx"/>`,
);

function bulletXml(bullet, look) {
  const color = bullet.color ? `<a:buClr>${tint(bullet.color, look)}</a:buClr>` : "";
  const { number: type, start } = bullet;
  if (type)
    return `${color}<a:buFontTx/><a:buAutoNum${attrs({ type, startAt: start > 1 && start })}/>`;
  const face = bullet.char === "§" ? 'typeface="Wingdings" pitchFamily="2" charset="2"' : 'typeface="Arial"';
  return `${color}<a:buFont ${face}/><a:buChar char="${esc(bullet.char)}"/>`;
}

function paragraphs(text, { look, nameOf, click, lang }, cell) {
  const links = new Map(
    text.paragraphs.flatMap((p) => p.runs.filter((run) => run.text?.trim()).map((run) => [run.link?.element, run.link])),
  );
  if (!cell && links.size === 1 && !links.has(undefined)) [text.wholeLink] = links.values(); // a box that is one link stays the color it was
  return text.paragraphs
    .map((p) => {
      const mark = p.bullet ? bulletXml(p.bullet, look) : "<a:buNone/>";
      const isLtr = (run) => p.rtl !== undefined && run.direction === "ltr" && !(run.mixed ?? /[\u0590-\u08ff]/u.test(run.text));
      const style = (run, tag = "a:rPr") => {
        const font = nameOf(run.font);
        const raised = run.rise !== undefined;
        const size = raised ? Math.min(run.size * 1.5, Math.max(...p.sizes)) : run.size; // shown at two thirds, but lines are spaced by the full size
        const link = text.wholeLink || tag !== "a:rPr" ? "" : click(run.link);
        // Office uses the proofing language even for signs with no strong direction.
        // An explicit rtl="0" alone still reverses percentages in an Arabic paragraph.
        const ltr = isLtr(run);
        const language = locale(run.lang ?? lang);
        const latin = ltr && /^(ar|he|fa|ur|ps|yi|dv|syr)-/i.test(language);
        // Under a Chinese, Japanese or Korean one it writes Arabic and Hebrew letters from left to right.
        const semitic = /^(zh|ja|ko)-/i.test(language) && /[\u0590-\u08ff]/u.test(run.text);
        const own = latin ? "en-US" : semitic ? (/\p{Script=Hebrew}/u.test(run.text) ? "he-IL" : "ar-SA") : language;
        const set = {
          lang: own,
          altLang: own === language ? undefined : language,
          sz: Math.max(100, Math.round(size * 50)),
          b: font.bold ? 1 : 0,
          i: font.italic ? 1 : 0,
          u: UNDERLINES[run.underline] ?? "none",
          strike: run.strike && "sngStrike",
          kern: run.font.kern === false ? 0 : 100, // kern from 1 pt up, or never
          cap: run.caps,
          spc: Math.round(run.spacing * 50) || undefined,
          baseline: raised ? Math.round((run.rise / size) * 1e5) : undefined,
          dirty: 0,
        };
        return xml`
          <${tag}${attrs(set)}>
          ${run.stroke ? lineXml(run.stroke, look) : ""}${paint(run.color, look)}
          ${run.shadow ? shadowXml(run.shadow, { w: 1, h: 1 }, look) : ""}
          ${run.underlineColor ? `<a:uFill>${paint(run.underlineColor, look)}</a:uFill>` : ""}
          ${["latin", "ea", "cs"].map((script) => `<a:${script} typeface="${esc(font.typeface)}"/>`).join("")}
          ${link && `${link}>${OWN_COLOR}</a:hlinkClick>`}${ltr ? '<a:rtl val="0"/>' : ""}</${tag}>
        `;
      };
      const line = (run) => `<a:br>${style(run)}</a:br>`;
      const say = (run, words) => {
        if (!words) return "";
        // Even in an LTR run, Office can put a currency sign after the digits.
        if (p.rtl !== undefined && run.direction === "ltr") words = words.replace(/\p{Sc}(?=\p{N})/gu,
          (sign) => sign === "$" ? sign : `\u200e${sign}\u200e`);
        // In some decks it reads "4B" from right to left without such marks, whatever the run says.
        if (p.rtl && isLtr(run)) words = `\u200e${words}\u200e`;
        return `<a:r>${style(run)}<a:t>${esc(words)}</a:t></a:r>`;
      };
      const runs = p.runs
        .map((run) =>
          run.stop
            ? line(run)
            : p.fixed
              ? run.text
                  .split(/ ?\u2028/)
                  .map((words) => say(run, words))
                  .join(line(run))
              : say(run, run.text.replaceAll("\u2028", "")),
        )
        .join("");
      // Office can otherwise fall back to the table theme for the first
      // cell even when all runs name their embedded subset.
      const base = cell && p.splitFont ? style(p.runs[0], "a:defRPr") : "";
      return xml`
        <a:p><a:pPr${attrs({ marL: emu(p.left), indent: emu(p.indent ?? 0), algn: p.align, rtl: p.rtl === undefined ? undefined : +p.rtl })}>
        <a:lnSpc><a:spcPct val="${Math.round(p.spacing * 1e5)}"/></a:lnSpc><a:spcBef>
        <a:spcPts val="${Math.round(p.before * 50)}"/></a:spcBef>${mark}${base}</a:pPr>
        ${runs}${style(p.runs.at(-1), "a:endParaRPr")}</a:p>
      `;
    })
    .join("");
}

function tableXml(table, words, fill, look) {
  // A merged cell still has a physical cell in every row and column. Office
  // paints each segment of the perimeter from the cell it actually touches.
  const at = table.rows.map(() => []);
  for (const cell of table.cells)
    for (let r = 0; r < cell.rows; r++)
      for (let c = 0; c < cell.columns; c++)
        at[cell.row + r][cell.column + c] = {
          row: cell.row + r, column: cell.column + c,
          text: r || c ? null : cell.text, fill: cell.fill,
          spans: {
            gridSpan: !c && cell.columns > 1 && cell.columns, rowSpan: !r && cell.rows > 1 && cell.rows,
            hMerge: c > 0 && 1, vMerge: r > 0 && 1,
          },
          top: !r && cell.top, bottom: r === cell.rows - 1 && cell.bottom,
          left: !c && cell.left, right: c === cell.columns - 1 && cell.right,
          // PowerPoint reads the whole perimeter from the anchor. Never
          // propagate that perimeter to a seam inside the merged region.
          anchor: !r && !c && cell,
          x: cell.x, y: cell.y, w: cell.w, h: cell.h,
        };
  const empty = '<a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr sz="100"/></a:p></a:txBody>';
  const neighbor = ({ row, column, anchor }, side) => ({
    top: at[row - 1]?.[column].bottom,
    bottom: at[row + (anchor?.rows || 1)]?.[column].top,
    left: at[row][column - 1]?.right,
    right: at[row][column + (anchor?.columns || 1)]?.left,
  })[side];
  // The heavier of two shared borders wins, as in the browser.
  const edge = (cell, side) =>
    [cell[side] || cell.anchor?.[side], neighbor(cell, side)].filter(Boolean).sort((a, b) => b.w - a.w)[0];
  const cellXml = (row, column) => {
    const cell = at[row][column];
    const p = cell.text?.paragraphs.length === 1 && cell.text.paragraphs[0];
    const aligned = cell.text?.paragraphs[0].align;
    // Keep the aligned edge of a column, including on either side of a
    // manual line break. A wrapped header would push every row below it down.
    let overflow = 0;
    if (p && cell.text.most === Infinity) {
      const edgeSpace = aligned === "l" ? cell.text.sides.left - cell.x
        : aligned === "r" ? cell.x + cell.w - cell.text.sides.right : 0;
      const available = cell.w - Math.max(0, edgeSpace);
      const need = cell.text.least * (edgeSpace > 0 ? 1.02 : 1.05) + 2;
      if (need > available) {
        const lines = p.runs.map((r) => r.stop ? "\n" : r.text).join("").split("\n");
        const length = Math.max(1, ...lines.map((s) => s.length));
        const by = Math.min((need - available) / length, p.sizes[0] * 0.035);
        for (const run of p.runs) run.spacing -= by;
        overflow = need - available - by * length;
      }
    }
    const seated = cell.text && words(cell.text, cell);
    // A table cell cannot turn off wrapping. Give a tight single line
    // (particularly italics) a little of its padding before it can reflow.
    const inset = seated?.insets ?? [0, 0, 0, 0];
    if (cell.text?.most === Infinity) {
      const room = cell.w - cell.text.least * 1.06 - 2;
      if (inset[0] + inset[2] > room) {
        if (aligned === "ctr") {
          const spare = Math.min(inset[0], inset[2], (inset[0] + inset[2] - room) / 2);
          inset[0] -= spare;
          inset[2] -= spare;
        } else {
          const first = aligned === "r" ? 2 : 0;
          inset[2 - first] = clamp(room - inset[first], 0, inset[2 - first]);
          if (overflow > 0) inset[first] = Math.max(0, inset[first] - overflow);
        }
      }
    }
    if (p && p.sizes.length === 1) {
      // Office rounds the minimum cell height up before adding margins.
      const room = Math.max(0, cell.h - p.step - Math.max(3, p.sizes[0] * 0.08));
      inset[1] = Math.min(inset[1], room);
      inset[3] = Math.min(inset[3], room - inset[1]);
    }
    const [l, t, r, b] = inset.map(emu);
    const borders = ["left", "right", "top", "bottom"].map((side) =>
      lineXml(edge(cell, side), look, `a:ln${side[0].toUpperCase()}`),
    );
    return xml`
      <a:tc${attrs(cell.spans)}>
      ${seated ? `<a:txBody><a:bodyPr/><a:lstStyle/>${seated.xml}</a:txBody>` : empty}
      <a:tcPr marL="${l}" marR="${r}" marT="${t}" marB="${b}" anchor="${seated?.anchor ?? "ctr"}">
      ${borders.join("")}${fill(cell.fill)}</a:tcPr></a:tc>
    `;
  };
  const rows = table.rows.map(
    (h, row) => `<a:tr h="${emu(h)}">${table.columns.map((_, column) => cellXml(row, column)).join("")}</a:tr>`,
  );
  return xml`
    <a:tbl><a:tblPr${attrs({ firstRow: table.headerRow && 1, firstCol: table.headerColumn && 1 })}/>
    <a:tblGrid>${table.columns.map((w) => `<a:gridCol w="${emu(w)}"/>`).join("")}</a:tblGrid>
    ${rows.join("")}</a:tbl>
  `;
}

// ---------- the deck's own theme ----------

// The colors and typefaces used most become the theme, so a new box starts in the deck's look and changing a theme color changes the deck.
function palette(slides, nameOf) {
  const count = (map, k, by) => k && map.set(k, (map.get(k) ?? 0) + by);
  const backs = new Map();
  const inks = new Map();
  const fills = new Map();
  const titles = new Map();
  const bodies = new Map();
  const spacing = new Map();
  const heads = [];
  const text = (t) =>
    t.paragraphs.forEach((p) => {
      if (t.title) heads.push({ ...t.sides, y: t.y, h: t.h, size: p.sizes[0] });
      else count(spacing, Math.round((p.leading / p.sizes[0] / LINE) * 20) * 5000, p.sizes.length);
      p.runs.forEach((run) => {
        if (!run.text) return;
        count(inks, run.color.hex, run.text.length);
        count(t.title ? titles : bodies, nameOf(run.font).typeface, run.text.length);
      });
    });
  const visit = (item) => {
    if (item.kind === "text") text(item);
    if (item.text) text(item.text);
    count(fills, item.fill?.hex, item.w * item.h);
    count(fills, item.line?.color.hex, 100);
    item.items?.forEach(visit);
    item.cells?.forEach((cell) => {
      count(fills, cell.fill?.hex, cell.w * cell.h);
      if (cell.text) text(cell.text);
    });
  };
  for (const s of slides) {
    count(backs, s.background.hex ?? s.background.stops?.[0].hex, 1);
    s.items.forEach(visit);
  }
  const most = (map) => [...map].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const light = (hex) =>
    [0.3, 0.59, 0.11].reduce((sum, k, i) => sum + k * parseInt(hex.slice(2 * i, 2 * i + 2), 16), 0);
  const back = most(backs)[0] ?? "FFFFFF";
  const ink =
    most(inks).find((hex) => Math.abs(light(hex) - light(back)) > 90) ?? (light(back) > 128 ? "000000" : "FFFFFF");
  const dark = light(back) < light(ink);
  const others = [...new Set([...most(fills), ...most(inks), ...most(backs)])].filter(
    (hex) => hex !== back && hex !== ink,
  );
  const back2 = others.find((hex) => light(hex) > 128 !== dark) ?? back;
  const ink2 = others.find((hex) => light(hex) > 128 === dark) ?? ink;
  const spare = others.filter((hex) => hex !== back2 && hex !== ink2);
  const stands = (hex) => Math.abs(light(hex) - light(back)) > 40;
  const accents = [...spare.filter(stands), ...spare.filter((hex) => !stands(hex))].slice(0, 6);
  const pad = Array.from({ length: 6 }, (_, i) => accents[i] ?? [ink2, back2, ...accents][i % (2 + accents.length)]);
  const scheme = new Map([
    ["dk1", dark ? back : ink],
    ["lt1", dark ? ink : back],
    ["dk2", dark ? back2 : ink2],
    ["lt2", dark ? ink2 : back2],
    ...pad.map((hex, i) => [`accent${i + 1}`, hex]),
    ["hlink", ink],
    ["folHlink", ink],
  ]);
  const names = new Map(
    [
      [back, "bg1"],
      [ink, "tx1"],
      [back2, "bg2"],
      [ink2, "tx2"],
      ...accents.map((hex, i) => [hex, `accent${i + 1}`]),
    ].reverse(),
  );
  const usual = heads.sort((a, b) => a.size - b.size)[heads.length >> 1];
  const bodyFace = most(bodies)[0] ?? most(titles)[0] ?? "Arial";
  return {
    scheme,
    names,
    light,
    dark,
    background: { hex: back, a: 1 },
    titleFace: most(titles)[0] ?? bodyFace,
    bodyFace,
    spacing: most(spacing)[0] ?? 100000,
    title: usual
      ? {
          x: usual.left,
          y: usual.y,
          w: Math.max(usual.right - usual.left, 1200),
          h: Math.min(usual.h, 260),
          size: usual.size,
        }
      : { x: 96, y: 72, w: 1728, h: 160, size: 80 },
  };
}
