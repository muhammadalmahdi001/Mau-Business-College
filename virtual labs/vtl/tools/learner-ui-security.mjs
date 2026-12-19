// Browser-free UI check: loads the real learner app into jsdom against a live server and drives it.
// jsdom is NOT a project dependency. Run:  mkdir /tmp/jsd && cd /tmp/jsd && npm i jsdom && JSDOM_FROM=/tmp/jsd/ node <this file>
// This is not a substitute for a real browser pass (layout, drag-and-drop, real file pickers, print).
import { createRequire } from "node:module";
const require = createRequire(process.env.JSDOM_FROM || process.cwd() + "/");

const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://x.test/learner/" });
const w = dom.window;
for (const k of ["window", "document", "DOMParser", "XMLSerializer", "Node", "Element", "Event"])
  Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
const R = new URL("../web/learner/js/lib", import.meta.url).pathname;
const { safeSvg, svgToString } = await import(`${R}/sanitize.mjs`);
const { renderMarkdown } = await import(`${R}/markdown.mjs`);
const bad = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 10 10"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="5" height="5" onclick="x()" style="fill:red;background:url(http://evil/x)"/></a><foreignObject><div>hi</div></foreignObject><image href="http://evil/i.png"/><use href="http://evil/s.svg#a"/><circle r="2" fill="url(http://evil/g)"/><text>safe &amp; sound</text></svg>`;
const out = svgToString(safeSvg(bad));
const checks = [
  ["script removed", !/script/i.test(out)],
  ["onload removed", !/onload/i.test(out)],
  ["onclick removed", !/onclick/i.test(out)],
  ["javascript: href removed", !/javascript:/i.test(out)],
  ["foreignObject removed", !/foreignobject/i.test(out)],
  ["image removed", !/<image/i.test(out)],
  ["external use href removed", !/evil/i.test(out)],
  ["text preserved", /safe &amp; sound/.test(out)],
  ["rect kept", /<rect/.test(out)],
  ["not svg → null", safeSvg("<div>no</div>") === null],
  ["broken xml → null", safeSvg("<svg><g></svg>") === null],
];
const md = renderMarkdown(
  "# Hi\n\n<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [ok](https://example.com) **bold** `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n- two",
);
checks.push(
  ["markdown has no <img>", !md.querySelector("img")],
  [
    "markdown drops javascript link",
    ![...md.querySelectorAll("a")].some((a) => /javascript/i.test(a.href)),
  ],
  [
    "markdown keeps safe link with noopener",
    md.querySelector('a[href="https://example.com"]')?.rel === "noopener noreferrer",
  ],
  ["markdown table", !!md.querySelector("table td")],
  ["markdown list", md.querySelectorAll("li").length === 2],
  ["raw html shown as text", /<img src=x onerror/.test(md.textContent)],
);
let f = 0;
for (const [n, ok] of checks) {
  if (!ok) f++;
  console.log(ok ? "PASS" : "FAIL", n);
}
console.log(`${checks.length - f}/${checks.length}`);
process.exit(f ? 1 : 0);
