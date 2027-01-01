// A PowerPoint chart with its data sheet, from <figure data-chart="column"> and the table inside it.
import JSZip from "jszip";
import { esc, XML, xml } from "./xml.mjs";

const column = (i) => String.fromCharCode(65 + i);

// From 1, the same, to 21, black on white
const contrast = (...pair) => {
  const [dark, bright] = pair.map((hex) => [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const v = parseInt(hex.slice(2 * i, 2 * i + 2), 16) / 255;
    return sum + share * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0.05)).sort((a, b) => a - b);
  return bright / dark;
};

/** Fits a chart to the color it stands on, and returns what to report. Words that were drawn on dark bars, say, stand beside
 *  them in PowerPoint: where their color would hardly show, they turn black or white. */
export function standOn(item, paper) {
  const notes = [];
  item.paper = paper;
  const drawn = item.run.color.hex;
  if (contrast(drawn, paper) < 2.5) {
    const dark = contrast("000000", paper) > contrast("FFFFFF", paper);
    item.run.color.hex = dark ? "000000" : "FFFFFF";
    notes.push([`The chart's words in ${dark ? "black" : "white"}`, `The #${drawn} of the drawing would hardly show on #${paper}, the color behind the chart`]);
  }
  const near = (hex) => [0, 2, 4].every((i) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(paper.slice(i, i + 2), 16)) < 24);
  for (const [name, color] of [...item.categories.map((name, i) => [name, item.tints[i]]), ...item.series.map((one) => [one.name, one.color])])
    if (color && near(color.hex))
      notes.push([`“${name}” in the color of the background`, "Nobody sees it in PowerPoint's chart: give its heading cell in the hidden table the color it has in the drawing"]);
  return notes;
}

/** The chart part and its workbook. PowerPoint opens the workbook when someone chooses Edit Data. */
export function chartParts(item, look, nameOf, lang) {
  const { type, stacked, categories, tints, format, axisFormat, ends, series, run, direct, paper } = item;
  const last = categories.length + 1;
  const round = type === "pie" || type === "doughnut";
  const many = series.length > 1;
  const across = type === "bar";
  const color = (hex) =>
    look.names.has(hex) ? `<a:schemeClr val="${look.names.get(hex)}"/>` : `<a:srgbClr val="${hex}"/>`;
  const fill = (inner) => `<a:solidFill>${inner}</a:solidFill>`;
  // A monochrome deck may have only two theme accents: ink and paper.
  // Reusing paper makes a whole series disappear, along with its legend key.
  const ground = look.light(paper);
  const apart = (hex) => Math.abs(look.light(hex) - ground);
  const { hex } = run.color;
  const theme = Array.from({ length: 6 }, (_, i) => look.scheme.get(`accent${i + 1}`));
  const extra = ground > 128 ? ["238478", "E69636", "3264A8", "AD4563", "8257AD", "658238"]
    : ["5FE0C5", "FFB547", "82BDFF", "FC8794", "D6ABFF", "C5E97C"];
  // No series borrows the color that another one asks for.
  const asked = new Set([...tints, ...series.map((s) => s.color)].map((tint) => tint?.hex));
  const palette = [...new Set([...theme.filter((c) => apart(c) > 55), hex, ...extra])].filter((c) => !asked.has(c));
  const accent = (i) => color(palette[i % palette.length]);
  const strings = (ref, values) =>
    xml`
      <c:strRef><c:f>${ref}</c:f><c:strCache><c:ptCount val="${values.length}"/>
      ${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join("")}</c:strCache></c:strRef>
    `;
  const paint = (inner) =>
    type === "line"
      ? `<c:spPr><a:ln w="38100" cap="rnd">${fill(inner)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>`
      : `<c:spPr>${fill(inner)}</c:spPr>${type === "bar" || type === "column" ? '<c:invertIfNegative val="0"/>' : ""}`;
  const slice = (_, j) => {
    const inner = tints[j] ? color(tints[j].hex) : accent(j);
    return `<c:dPt><c:idx val="${j}"/><c:bubble3D val="0"/><c:spPr>${fill(inner)}</c:spPr></c:dPt>`;
  };
  const all = series
    .map(
      (s, i) =>
        xml`
          <c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>
          ${strings(`Sheet1!$${column(i + 1)}$1`, [s.name])}</c:tx>
          ${round ? categories.map(slice).join("") : paint(s.color ? color(s.color.hex) : accent(i))}
          <c:cat>${strings(`Sheet1!$A$2:$A$${last}`, categories)}</c:cat><c:val><c:numRef>
          <c:f>Sheet1!$${column(i + 1)}$2:$${column(i + 1)}$${last}</c:f><c:numCache>
          <c:formatCode>General</c:formatCode><c:ptCount val="${s.values.length}"/>
          ${s.values.map((v, j) => (v === null ? "" : `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`)).join("")}
          </c:numCache></c:numRef></c:val>${type === "line" ? '<c:smooth val="0"/>' : ""}</c:ser>
        `,
    )
    .join("");
  const labels = xml`
    <c:dLbls><c:numFmt formatCode="${esc(format)}" sourceLinked="0"/>
    ${type === "doughnut" ? `<c:spPr>${fill(color(paper))}</c:spPr>` : ""}
    ${type === "pie" ? '<c:dLblPos val="outEnd"/>' : ""}
    <c:showLegendKey val="0"/><c:showVal val="${direct ? 1 : 0}"/><c:showCatName val="0"/>
    <c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>
  `;
  const axes = '<c:axId val="1"/><c:axId val="2"/>';
  const grouping = stacked ? "stacked" : "standard";
  const plot = round
    ? xml`
      <c:${type}Chart><c:varyColors val="1"/>${all}${labels}<c:firstSliceAng val="0"/>
      ${type === "doughnut" ? '<c:holeSize val="60"/>' : ""}</c:${type}Chart>
    `
    : type === "bar" || type === "column"
      ? xml`
        <c:barChart><c:barDir val="${type === "bar" ? "bar" : "col"}"/>
        <c:grouping val="${stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${all}${labels}
        <c:gapWidth val="40"/>${stacked ? '<c:overlap val="100"/>' : ""}${axes}</c:barChart>
      `
      : xml`
        <c:${type}Chart><c:grouping val="${grouping}"/><c:varyColors val="0"/>
        ${all}${labels}${type === "line" ? '<c:marker val="1"/>' : ""}${axes}</c:${type}Chart>
      `;
  const ink = fill(color(hex));
  const axis = `<c:spPr><a:ln w="12700">${ink}</a:ln></c:spPr>`;
  const grid = xml`
    <c:majorGridlines><c:spPr><a:ln w="9525">
    ${fill(`<a:srgbClr val="${hex}"><a:alpha val="16000"/></a:srgbClr>`)}
    </a:ln></c:spPr></c:majorGridlines>
  `;
  const scales = round
    ? ""
    : xml`
      <c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${across ? "maxMin" : "minMax"}"/></c:scaling>
      <c:delete val="0"/><c:axPos val="${across ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/>
      <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${axis}
      <c:crossAx val="2"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling>
      <c:orientation val="minMax"/>
      ${["max", "min"].map((end) => (ends[end] === undefined ? "" : `<c:${end} val="${ends[end]}"/>`)).join("")}</c:scaling>
      <c:delete val="${direct ? 1 : 0}"/><c:axPos val="${across ? "b" : "l"}"/>${direct ? "" : grid}
      <c:numFmt formatCode="${esc(axisFormat)}" sourceLinked="0"/>
      <c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="${across ? "high" : "low"}"/>${axis}
      <c:crossAx val="1"/><c:crosses val="${across ? "max" : "autoZero"}"/></c:valAx>
    `;
  const font = nameOf(run.font);
  const chart = xml`
    ${XML}
    <c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${plot}${scales}
    </c:plotArea>${many || round ? '<c:legend><c:legendPos val="t"/><c:overlay val="0"/></c:legend>' : ""}
    <c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>
    <a:defRPr sz="${Math.max(100, Math.round(run.size * 50))}" b="${font.bold ? 1 : 0}">${ink}
    <a:latin typeface="${esc(font.typeface)}"/></a:defRPr></a:pPr><a:endParaRPr lang="${lang}"/></a:p></c:txPr>
    <c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>
  `;
  return {
    xml: chart,
    workbook: workbook([
      ["", ...series.map((s) => s.name)],
      ...categories.map((name, i) => [name, ...series.map((s) => s.values[i])]),
    ]),
  };
}

function workbook(rows) {
  const zip = new JSZip();
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const pack = "http://schemas.openxmlformats.org/package/2006";
  const cell = (value, r) => {
    if (value === null || value === "") return "";
    if (typeof value === "number") return `<c r="${r}"><v>${value}</v></c>`;
    return `<c r="${r}" t="inlineStr"><is><t>${esc(value)}</t></is></c>`;
  };
  zip.file(
    "[Content_Types].xml",
    xml`
      ${XML}<Types xmlns="${pack}/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>
    `,
  );
  zip.file(
    "_rels/.rels",
    xml`
      ${XML}<Relationships xmlns="${pack}/relationships">
      <Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>
    `,
  );
  zip.file(
    "xl/workbook.xml",
    `${XML}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    xml`
      ${XML}<Relationships xmlns="${pack}/relationships">
      <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>
    `,
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    xml`
      ${XML}<worksheet xmlns="${main}"><sheetData>
      ${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, column(c) + (r + 1))).join("")}</row>`).join("")}
      </sheetData></worksheet>
    `,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
