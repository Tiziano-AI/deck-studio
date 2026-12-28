// Record bytes actually served to the renderer, not a later locator snapshot.
import { createHash, randomUUID } from "node:crypto";
import { open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

// Publish only complete bytes. Never truncate a prior output (or write through a link).
export async function replaceFile(path, bytes) {
  const temp = join(dirname(path), `.decks-${randomUUID()}`);
  const file = await open(temp, "wx");
  try {
    try { await file.writeFile(bytes); } finally { await file.close(); }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

export function identity(path, bytes) {
  return { path, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
}

export function sourceCapture(root) {
  const realRoot = realpath(root);
  const files = new Map();
  let external = false;
  return {
    async read(file) {
      const real = await realpath(file);
      const rel = relative(root, resolve(file));
      const realRelative = relative(await realRoot, real);
      if (!rel || rel.startsWith(`..${sep}`) || rel === ".." || realRelative.startsWith(`..${sep}`) || realRelative === "..") {
        throw new Error("render resource escapes source root");
      }
      const bytes = await readFile(real);
      const row = identity(rel.split(sep).join("/"), bytes);
      if (files.has(row.path) && files.get(row.path).sha256 !== row.sha256) {
        throw new Error(`source changed during rendering: ${row.path}`);
      }
      files.set(row.path, row);
      return bytes;
    },
    observe(page, origin) {
      return page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => {
        external = true;
        return route.abort("blockedbyclient");
      });
    },
    async finish() {
      if (external) throw new Error("external_resource");
      const rows = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
      for (const row of rows) await this.read(resolve(root, row.path));
      return { files: rows, external_resources: [] };
    },
  };
}
