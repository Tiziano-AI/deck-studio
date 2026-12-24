import { GatewayError } from "./policy.mjs";

/**
 * Refuse a Node.js the gateway must not run on: the 26.x line only, from the
 * first release with every security fix it relies on. The server and the access
 * CLI call this when started directly, and the image build calls it on its base.
 */
export function requireSupportedNode(version = process.versions.node) {
  const [minor, patch] = /^26\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? [];
  if (minor === undefined || minor < 15 || (minor === 15 && patch < 1)) {
    throw new GatewayError("unsupported_node", `Node.js >=26.15.1 <27 is required (found ${version}).`, 503);
  }
}
