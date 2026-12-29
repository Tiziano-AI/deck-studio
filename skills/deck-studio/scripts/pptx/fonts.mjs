// Web fonts in the form PowerPoint reads: one static TrueType file per weight, in an EOT envelope.
import * as hb from "harfbuzzjs";
import subsetFont from "subset-font";
import fontverter from "fontverter";

const WEIGHTS = {
  100: "Thin",
  200: "ExtraLight",
  300: "Light",
  500: "Medium",
  600: "SemiBold",
  800: "ExtraBold",
  900: "Black",
};
const STYLE_WORDS = /[\s-]+(thin|(extra|ultra|semi|demi)?-?(light|bold)|regular|book|medium|black|heavy|italic)$/i;

// PowerPoint spaces lines at 1.2 em times the percentage, whatever the font says, and seats the baseline
// at three quarters of that. Other programs follow the font. These figures make both agree, so a line
// lands in the same place everywhere and the percentage in the file means one thing.
export const LINE = 1.2;
const ASCENT = 0.9;
const DESCENT = 0.3;

export const seatOf = (pitch) => (pitch * ASCENT) / LINE;

const hbFont = (bytes, axes = {}) => {
  const font = new hb.Font(new hb.Face(new hb.Blob(bytes)));
  font.setVariations(Object.entries(axes).map(([tag, value]) => new hb.Variation(tag, value)));
  return font;
};

/** Opens a font file as the deck supplied it (TTF, OTF, WOFF or WOFF2). */
export async function openFont(bytes) {
  const sfnt = await fontverter.convert(Buffer.from(bytes), "sfnt");
  const face = new hb.Face(new hb.Blob(sfnt));
  const name = (id) => face.getName(id, "en")?.trim();
  // fsType: 0 installable and 8 editable may travel in a document that stays editable; when several are set the freest counts.
  const tables = readTables(sfnt);
  const rights = tables.get("OS/2")?.readUInt16BE(8);
  const usage = rights & 0xe;
  // "DejaVu Sans" is also the family of its condensed face; without the word a computer's own, wider one would be used
  const width = /((semi|extra|ultra)[ -]?)?(condensed|compressed|narrow|expanded|extended|wide)/i.exec(name(17) ?? "")?.[0];
  const family = name(16) || name(1) || "";
  return {
    sfnt,
    family: width && !family.toLowerCase().includes(width.toLowerCase()) ? `${family} ${width}` : family,
    axes: face.getAxisInfos(),
    glyphs: new Set(face.collectUnicodes()),
    truetype: tables.has("glyf"),
    embeddable: tables.has("glyf") && rights !== undefined && !(rights & 0x200) && (!usage || Boolean(usage & 8)),
  };
}

/** The family, and the regular or bold slot in it, that PowerPoint's font menu would use for this weight. */
export function officeName({ family, axes }, weight, width = 100, optical) {
  // "Archivo Black" is the name of a font drawn at one weight; "Archivo Thin" is only where a variable one starts.
  if (axes.wght || weight !== 400 || /(thin|light)$/i.test(family))
    while (STYLE_WORDS.test(family)) family = family.replace(STYLE_WORDS, "");
  const bold = weight === 700;
  const named = WEIGHTS[weight] ?? (weight === 400 || bold ? "" : String(weight));
  return {
    family: [family, optical && `${Math.round(optical)}pt`, width === 100 ? "" : `Width ${width}`, named].filter(Boolean).join(" "),
    bold,
  };
}

/** The characters these OpenType features draw differently, each with the glyph they give it. */
export function restyled(font, axes, features, language) {
  const changed = new Map();
  if (!features) return changed;
  const face = hbFont(font.sfnt, axes);
  let script;
  try {
    script = new Intl.Locale(language || "en").maximize().script;
  } catch {
    script = "Latn";
  }
  const buffer = new hb.Buffer();
  const glyphOf = (code, on) => {
    buffer.reset();
    const text = String.fromCodePoint(code);
    buffer.addText(text);
    // An isolated digit has no script for HarfBuzz to infer. Some faces
    // offer lining and tabular digits only in the surrounding script.
    if (/\p{Script=Common}/u.test(text)) buffer.setScript(script || "Latn");
    buffer.guessSegmentProperties();
    hb.shape(face, buffer, on);
    const glyphs = buffer.getGlyphInfosAndPositions();
    return glyphs.length === 1 ? glyphs[0].codepoint : undefined;
  };
  const on = features?.split(",").flatMap((feature) => hb.Feature.fromString(feature) ?? []);
  if (on?.length)
    for (const code of font.glyphs) {
      const glyph = glyphOf(code, on);
      if (glyph !== undefined && glyph !== glyphOf(code)) changed.set(code, glyph);
    }
  return changed;
}

/** One weight of a font as embedded TrueType under the given name, with every glyph kept so it can be typed in.
 *  Alternate figures and stylistic sets use the glyphs picked by the browser. */
export async function embedFont(font, axes, family, { bold, italic, features, language, strings }) {
  let bytes = font.sfnt;
  if (Object.keys(font.axes).length)
    bytes = await subsetFont(bytes, undefined, { keepAllGlyphs: true, targetFormat: "truetype", variationAxes: axes });
  const tables = readTables(bytes);
  for (const tag of ["DSIG", "STAT", "MVAR", "HVAR"]) tables.delete(tag);
  const em = tables.get("head").readUInt16BE(18);
  const up = Math.round(ASCENT * em);
  const down = Math.round(DESCENT * em);
  const [head, hhea, os2] = ["head", "hhea", "OS/2"].map((tag) =>
    tables.set(tag, Buffer.from(tables.get(tag))).get(tag),
  );
  head.writeUInt16BE((bold ? 1 : 0) | (italic ? 2 : 0), 44);
  hhea.writeInt16BE(up, 4);
  hhea.writeInt16BE(-down, 6);
  hhea.writeInt16BE(0, 8);
  os2.writeUInt16BE(bold ? 700 : 400, 4);
  os2.writeUInt16BE(
    (os2.readUInt16BE(62) & ~0xe1) | (italic ? 1 : 0) | (bold ? 0x20 : 0) | (bold || italic ? 0 : 0x40),
    62,
  );
  os2.writeInt16BE(up, 68);
  os2.writeInt16BE(-down, 70);
  os2.writeInt16BE(0, 72);
  os2.writeUInt16BE(up, 74);
  os2.writeUInt16BE(down, 76);
  if (strings && tables.has("GPOS") && !tables.has("kern")) {
    const pairs = classicKerning(bytes, strings, features);
    if (pairs) tables.set("kern", pairs);
  }
  if (features) {
    const redrawn = restyled({ sfnt: bytes, glyphs: font.glyphs }, {}, features, language); // glyphs are numbered anew
    const glyphs = hbFont(bytes);
    tables.set("cmap", characterMap([...font.glyphs].map((code) => [code, redrawn.get(code) ?? glyphs.glyph(code)])));
  }
  const style = [bold && "Bold", italic && "Italic"].filter(Boolean).join(" ") || "Regular";
  const full = style === "Regular" ? family : `${family} ${style}`;
  const face = new hb.Face(new hb.Blob(font.sfnt));
  const kept = [0, 7, 13, 14].map((id) => [id, face.getName(id, "en")]);
  const names = [
    ...kept,
    [1, family],
    [2, style],
    [3, `${full}; Deck Studio`],
    [4, full],
    [5, "Version 1.0"],
    [6, full.replace(/[^\x21-\x7e]|[[\](){}<>/%]/g, "").slice(0, 63) || `DeckFont-${font.sfnt.readUInt32BE(16).toString(16)}`],
  ];
  tables.set("name", nameTable(names.filter(([, text]) => text).sort((a, b) => a[0] - b[0])));
  return envelope(writeTables(tables), [family, style, "Version 1.0", full, ""], bold, italic);
}

// PowerPoint for Mac does not use all GPOS kerning in embedded fonts.
// Keep GPOS for other readers, and mirror the pairs in the deck in a
// classic horizontal table. Shape after instancing: glyph IDs may change.
// PowerPoint kerns the letters as typed, even where it then draws a
// contextual alternate, so the pairs without those belong there too.
function classicKerning(bytes, strings, features) {
  const font = hbFont(bytes);
  const style = features?.split(",").flatMap((f) => hb.Feature.fromString(f) ?? []) ?? [];
  const buffer = new hb.Buffer();
  const shape = (text, kern, context) => {
    buffer.reset();
    buffer.addText(text);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer, [...style, ...[`kern=${kern}`, `calt=${context}`].map((f) => hb.Feature.fromString(f))]);
    return buffer.getGlyphInfosAndPositions();
  };
  const pairs = new Map();
  for (const context of [0, 1]) for (const text of strings) {
    if (text.length < 2) continue;
    const plain = shape(text, 0, context), fitted = shape(text, 1, context);
    if (plain.length !== fitted.length) continue; // a substitution is not a pair adjustment
    for (let i = 0; i + 1 < fitted.length; i++) {
      const left = fitted[i].codepoint, right = fitted[i + 1].codepoint;
      const delta = fitted[i].xAdvance - plain[i].xAdvance;
      if (delta && left && right && delta >= -32768 && delta < 32768) pairs.set(left * 65536 + right, delta);
    }
  }
  if (!pairs.size) return;
  const n = pairs.size;
  if (14 + 6 * n > 65535) throw new Error("Too many distinct kerning pairs for a classic font table");
  const table = Buffer.alloc(18 + 6 * n);
  const power = Math.floor(Math.log2(n));
  const span = 6 * 2 ** power;
  put16(table, 0, [0, 1, 0, 14 + 6 * n, 1, n, span, power, 6 * n - span]);
  let at = 18;
  for (const [pair, delta] of [...pairs].sort(([a], [b]) => a - b)) {
    at = table.writeUInt32BE(pair, at);
    at = table.writeInt16BE(delta, at);
  }
  return table;
}

/** The Embedded OpenType envelope PowerPoint keeps in ppt/fonts: a header, then the font itself, uncompressed. */
function envelope(ttf, names, bold, italic) {
  const tables = readTables(ttf);
  const os2 = tables.get("OS/2");
  const header = Buffer.alloc(82);
  header.writeUInt32LE(ttf.length, 4);
  header.writeUInt32LE(0x00020001, 8);
  os2.copy(header, 16, 32, 42);
  header[26] = 1;
  header[27] = italic ? 1 : 0;
  header.writeUInt32LE(bold ? 700 : 400, 28);
  header.writeUInt16LE(os2.readUInt16BE(8), 32);
  header.writeUInt16LE(0x504c, 34);
  for (let i = 0; i < 4; i++) header.writeUInt32LE(os2.readUInt32BE(42 + 4 * i), 36 + 4 * i);
  if (os2.readUInt16BE(0)) for (let i = 0; i < 2; i++) header.writeUInt32LE(os2.readUInt32BE(78 + 4 * i), 52 + 4 * i);
  header.writeUInt32LE(tables.get("head").readUInt32BE(8), 60);
  const strings = names.flatMap(
    (text, i) => {
      const size = Buffer.alloc(2);
      const body = Buffer.from(text, "utf16le");
      size.writeUInt16LE(body.length);
      return i ? [Buffer.alloc(2), size, body] : [size, body];
    },
  );
  const whole = Buffer.concat([header, ...strings, ttf]);
  whole.writeUInt32LE(whole.length, 0);
  return whole;
}

function readTables(bytes) {
  const tables = new Map();
  for (let i = 0, at = 12; i < bytes.readUInt16BE(4); i++, at += 16) {
    const from = bytes.readUInt32BE(at + 8);
    tables.set(bytes.toString("latin1", at, at + 4), bytes.subarray(from, from + bytes.readUInt32BE(at + 12)));
  }
  return tables;
}

function put16(buffer, offset, values) {
  for (const value of values) offset = buffer.writeUInt16BE(value, offset);
}
function put32(buffer, offset, values) {
  for (const value of values) offset = buffer.writeUInt32BE(value, offset);
}

function writeTables(tables) {
  const sum = (bytes) => {
    let total = 0;
    for (let i = 0; i < bytes.length; i += 4) total = (total + bytes.readUInt32BE(i)) >>> 0;
    return total;
  };
  const entries = [...tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const power = Math.floor(Math.log2(entries.length));
  const directory = Buffer.alloc(12 + 16 * entries.length);
  const bodies = [];
  put16(directory, 0, [1, 0, entries.length, 16 << power, power, 16 * (entries.length - (1 << power))]);
  tables.get("head").writeUInt32BE(0, 8);
  let offset = directory.length;
  let head;
  entries.forEach(([tag, body], i) => {
    const padded = Buffer.concat([body, Buffer.alloc(-body.length & 3)]);
    const at = 12 + 16 * i;
    directory.write(tag, at, "latin1");
    put32(directory, at + 4, [sum(padded), offset, body.length]);
    if (tag === "head") head = offset;
    offset += padded.length;
    bodies.push(padded);
  });
  const file = Buffer.concat([directory, ...bodies]);
  file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, head + 8);
  return file;
}

// Which glyph each character shows, in runs where both numbers go up together: format 4 for the first 65,535
// characters, which every program reads, and format 12 for all of them.
function characterMap(pairs) {
  const runs = [];
  for (const [code, glyph] of pairs.filter(([, glyph]) => glyph).sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && code === last.to + 1 && glyph === last.glyph + code - last.from && code !== 0xffff) last.to = code;
    else runs.push({ from: code, to: code, glyph });
  }
  const long = Buffer.alloc(16 + 12 * runs.length);
  put32(long, 0, [12 << 16, long.length, 0, runs.length]);
  for (const [i, { from, to, glyph }] of runs.entries()) put32(long, 16 + 12 * i, [from, to, glyph]);
  const basic = runs.filter((run) => run.to < 0xffff);
  basic.push({ from: 0xffff, to: 0xffff, glyph: 0x10000 }); // the end mark the format asks for, showing no glyph
  const n = basic.length;
  const power = Math.floor(Math.log2(n));
  const words = [4, 16 + 8 * n, 0, 2 * n, 2 << power, power, 2 * (n - (1 << power))];
  words.push(...basic.map((run) => run.to), 0, ...basic.map((run) => run.from));
  words.push(...basic.map((run) => (run.glyph - run.from) & 0xffff), ...basic.map(() => 0));
  const maps = [[10, long]];
  if (2 * words.length < 0x10000) {
    const short = Buffer.alloc(2 * words.length);
    put16(short, 0, words);
    maps.unshift([1, short]);
  }
  const head = Buffer.alloc(4 + 8 * maps.length);
  head.writeUInt16BE(maps.length, 2);
  let offset = head.length;
  maps.forEach(([encoding, body], i) => {
    head.writeUInt16BE(3, 4 + 8 * i);
    head.writeUInt16BE(encoding, 6 + 8 * i);
    head.writeUInt32BE(offset, 8 + 8 * i);
    offset += body.length;
  });
  return Buffer.concat([head, ...maps.map(([, body]) => body)]);
}

function nameTable(names) {
  const bodies = names.map(([, text]) => Buffer.from(text, "utf16le").swap16());
  const head = Buffer.alloc(6 + 12 * names.length);
  head.writeUInt16BE(names.length, 2);
  head.writeUInt16BE(head.length, 4);
  let offset = 0;
  names.forEach(([id], i) => {
    put16(head, 6 + 12 * i, [3, 1, 0x409, id, bodies[i].length, offset]);
    offset += bodies[i].length;
  });
  return Buffer.concat([head, ...bodies]);
}
