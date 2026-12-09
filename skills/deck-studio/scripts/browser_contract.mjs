import { createHash } from "node:crypto";

// One reviewed CfT identity. Updating requires reviewing this version's official
// metadata and rerunning render/export qualification, never resolving "latest".
export const browserVersion = "159.0.8154.59";
export const browserMetadata = "https://googlechromelabs.github.io/chrome-for-testing/159.0.8154.59.json";
export const browserMetadataSha256 = "2c39cb1aa90c183330cc4c7a7afb8590423f08f9f579f0977dc1a829e6abdbf3";
export const qualifiedBrowserVersion = (value) => value.trim() === `Google Chrome for Testing ${browserVersion}`;
export async function verifyBrowserMetadata(request = fetch) {
  const response = await request(browserMetadata, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("BROWSER_METADATA_UNAVAILABLE");
  const bytes = await response.text();
  if (createHash("sha256").update(bytes).digest("hex") !== browserMetadataSha256) throw new Error("BROWSER_METADATA_CHANGED");
}
