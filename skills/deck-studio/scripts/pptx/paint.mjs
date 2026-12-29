/** What the browser painted of a slide's elements and texts, in document order. Take this before inserting stand-ins.
 *  Blink lists ::after before its owner's text, and can return several layout rows for a single pseudo-element (e.g.
 *  quotes); the first row of a list's marker is where that marker stands. */
export async function snapshot(cdp, index) {
  const { documents: [{ nodes, layout }], strings } = await cdp.send("DOMSnapshot.captureSnapshot", {
    computedStyles: ["z-index"], includePaintOrder: true,
  });
  const pseudos = new Map(nodes.pseudoType.index.map((id, i) => [id, strings[nodes.pseudoType.value[i]]]));
  const shadow = new Set(nodes.shadowRootType.index);
  const seen = new Map();
  const data = new Map();
  const result = [];
  let root = -1;
  for (const [i, parent] of nodes.parentIndex.entries()) {
    if (root < 0) {
      const attrs = nodes.attributes[i];
      if (!attrs?.some((k, j) => !(j % 2) && strings[k] === "class" && strings[attrs[j + 1]]?.split(/\s+/).includes("slide"))
          || index-- !== 0) continue;
      root = i;
    } else if (parent < root) break;
    if (shadow.has(i) || (i !== root && !seen.has(parent))) continue;
    const pseudo = pseudos.get(i);
    if (pseudo) {
      const owner = seen.get(parent);
      owner[pseudo] = {};
      seen.set(i, owner[pseudo]);
    } else if (nodes.nodeType[i] === 1 || nodes.nodeType[i] === 3) {
      const row = { name: strings[nodes.nodeName[i]] };
      if (nodes.nodeType[i] === 3) data.set(row, strings[nodes.nodeValue[i]] ?? "");
      seen.set(i, row);
      result.push(row);
    }
  }
  const contexts = new Set(layout.stackingContexts.index);
  for (const [i, id] of layout.nodeIndex.entries()) {
    const row = seen.get(id);
    if (!row) continue;
    row.order = layout.paintOrders[i];
    if (contexts.has(i)) {
      row.context = true;
      // The layer index starts at the context's background. Its negative
      // children follow that background, but precede the context's flow text.
      if (+strings[layout.styles[i][0]] < 0) row.behind = row.order - layout.nodeIndex.length;
    }
    if (layout.text[i] >= 0) row.text = (row.text ?? "") + strings[layout.text[i]];
    if (pseudos.get(id) === "marker") row.at ??= layout.bounds[i];
  }
  // Blink gives a styled initial a separate paint record before the remaining text, or the remaining ::before.
  for (const [i, row] of result.entries()) {
    const initial = row["first-letter"]?.text;
    if (!initial) continue;
    const text = result.slice(i + 1).find((next) => data.get(next)?.trim());
    const own = data.get(text)?.trimStart().toLowerCase().startsWith(initial.toLowerCase());
    const rest = own ? text : (row.before ?? text);
    if (rest) rest.text = initial + (rest.text ?? "");
  }
  return result;
}
