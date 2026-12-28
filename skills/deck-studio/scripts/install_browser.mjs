// Downloads the reviewed Chrome for Testing into the package this file lies in.
// runtime_install.mjs runs the copy in its staging directory, whose node_modules
// supply the downloader. Render and export commands never import this.
import { browserRoot, browserVersion, verifyBrowserMetadata } from "./browser_contract.mjs";

// Node.js looks in parent directories for a package that is absent here, and the current runtime lies in one.
const downloader = import.meta.resolve("@puppeteer/browsers");
if (!downloader.startsWith(new URL("../node_modules/", import.meta.url).href)) throw new Error(`The browser downloader lies outside this package: ${downloader}`);
const { Browser, install } = await import(downloader);
await verifyBrowserMetadata();
await install({ browser: Browser.CHROME, buildId: browserVersion, cacheDir: browserRoot });
