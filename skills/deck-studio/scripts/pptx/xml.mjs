// The little XML writing that pptx.mjs and chart.mjs share.
export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export const esc = (text) =>
  String(text)
    .replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "") // characters XML has no room for
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Attributes from an object; undefined and false ones are left out. */
export const attrs = (map) =>
  Object.entries(map)
    .filter(([, v]) => v !== undefined && v !== false)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join("");

/** A template that may be laid out over several lines: its own line breaks and indents are not part of the XML. */
export const xml = (parts, ...values) =>
  parts.map((part, i) => part.replace(/\n\s*/g, "") + (values[i] ?? "")).join("");
