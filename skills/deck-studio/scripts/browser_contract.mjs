import { createHash } from "node:crypto";

// One reviewed CfT identity. Updating requires reviewing this version's official
// metadata and rerunning render/export qualification, never resolving "latest".
export const browserVersion = "160.0.8195.19";
export const browserMetadata = "https://googlechromelabs.github.io/chrome-for-testing/160.0.8195.19.json";
export const browserMetadataSha256 = "1ca6a6d6039564792d57556e05fb7fb4693a903a7c31a019cfd5d74d32f081df";
export const qualifiedBrowserVersion = (value) => value.trim() === `Google Chrome for Testing ${browserVersion}`;
// The first launch of a new copy waits for the operating system to scan it: about
// four seconds when measured, past ten on a loaded Mac. Later ones are instant.
export const browserStartTimeout = 60000;
export async function verifyBrowserMetadata(request = fetch) {
  const response = await request(browserMetadata, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("BROWSER_METADATA_UNAVAILABLE");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== browserMetadataSha256) throw new Error("BROWSER_METADATA_CHANGED");
}
