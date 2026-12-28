// Downloads the reviewed Chrome for Testing into the package this file lies in.
// runtime_install.mjs runs the copy in its staging directory, whose node_modules
// supply the downloader. Render and export commands never import this.
import { Browser, install } from "@puppeteer/browsers";
import { browserRoot, browserVersion, verifyBrowserMetadata } from "./browser_contract.mjs";

await verifyBrowserMetadata();
await install({ browser: Browser.CHROME, buildId: browserVersion, cacheDir: browserRoot });
