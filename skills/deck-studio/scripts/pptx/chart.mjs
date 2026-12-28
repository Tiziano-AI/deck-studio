// A PowerPoint chart with its data sheet, from <figure data-chart="column"> and the table inside it.
import JSZip from "jszip";
import { esc, XML, xml } from "./xml.mjs";

const column = (i) => String.fromCharCode(65 + i);

/** The chart part and its workbook. PowerPoint opens the workbook when someone chooses Edit Data. */
export function chartParts({ type, stacked, categories, tints, format, series, run }, look, nameOf, lang) {
  const last = categories.length + 1;
  const round = type === "pie" || type === "doughnut";
  const many = series.length > 1;
  const color = (hex) =>
    look.names.has(hex) ? `<a:schemeClr val="${look.names.get(hex)}"/>` : `<a:srgbClr val="${hex}"/>`;
  const fill = (inner) => `<a:solidFill>${inner}</a:solidFill>`;
  const accent = (i) => `<a:schemeClr val="accent${(i % 6) + 1}"/>`;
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
    ${type === "line" || type === "pie" ? `<c:dLblPos val="${type === "pie" ? "outEnd" : "t"}"/>` : ""}
    <c:showLegendKey val="0"/><c:showVal val="${stacked && many ? 0 : 1}"/><c:showCatName val="0"/>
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
  const ink = fill(color(run.color.hex));
  const axis = `<c:spPr><a:ln w="12700">${ink}</a:ln></c:spPr>`;
  const across = type === "bar";
  const scales = round
    ? ""
    : xml`
      <c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${across ? "maxMin" : "minMax"}"/></c:scaling>
      <c:delete val="0"/><c:axPos val="${across ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/>
      <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${axis}
      <c:crossAx val="2"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling>
      <c:orientation val="minMax"/>
      ${series.every((s) => s.values.every((v) => v === null || v >= 0)) ? '<c:min val="0"/>' : ""}</c:scaling>
      <c:delete val="1"/><c:axPos val="${across ? "b" : "l"}"/><c:numFmt formatCode="General" sourceLinked="0"/>
      <c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1"/>
      <c:crosses val="autoZero"/></c:valAx>
    `;
  const font = nameOf(run.font);
  const chart = xml`
    ${XML}
    <c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>${plot}${scales}
    </c:plotArea>${many || round ? '<c:legend><c:legendPos val="t"/><c:overlay val="0"/></c:legend>' : ""}
    <c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>
    <a:defRPr sz="${Math.round(run.size * 50)}" b="${font.bold ? 1 : 0}">${ink}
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
