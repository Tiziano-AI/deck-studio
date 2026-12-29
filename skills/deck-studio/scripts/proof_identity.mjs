// Record bytes actually served to the renderer, not a later locator snapshot.
import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

// What stands where an export will be written: nothing, or one regular file. Ask again before replacing it.
export async function destination(path) {
  const file = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (file && (!file.isFile() || file.nlink !== 1n)) throw new Error("Choose a regular output file, not a symlink, hard link or directory.");
  return file;
}

export function unchanged(before, now) {
  return now?.ino === before?.ino && now?.dev === before?.dev && now?.ctimeNs === before?.ctimeNs;
}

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

// An export ends with its own hash, in a place its format ignores (a ZIP comment, a line after a PDF's end).
// Anything a person or another program saves afterwards breaks the seal, whatever the file still says about its maker.
const MARK = "Deck Studio HTML export";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const unsealed = MARK + "0".repeat(64);
export function seal(bytes) {
  bytes.write(digest(bytes.subarray(0, -64)), bytes.length - 64, "ascii");
  return bytes;
}
export function isSealed(bytes) {
  return bytes.subarray(-64 - MARK.length).equals(Buffer.from(MARK + digest(bytes.subarray(0, -64))));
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
