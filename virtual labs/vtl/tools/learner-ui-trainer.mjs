// Browser-free UI check for the TRAINER screens (task manager, submissions, help queue). Same setup as learner-ui-smoke.mjs.
// jsdom is NOT a project dependency. Run:  mkdir /tmp/jsd && cd /tmp/jsd && npm i jsdom && JSDOM_FROM=/tmp/jsd/ node <this file>
// This is not a substitute for a real browser pass (layout, drag-and-drop, real file pickers, print).
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(process.env.JSDOM_FROM || process.cwd() + "/");

const { JSDOM } = require("jsdom");
const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");

const { createApp } = await import(`${ROOT}/core/app.mjs`);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-smoke-"));
const { server } = await createApp({ dataDir: dir });
await new Promise((r) => server.listen(0, r));
const origin = `http://127.0.0.1:${server.address().port}`;

const login = await (
  await fetch(`${origin}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "trainer1", password: "vtl-dev" }),
  })
).json();
const dom = new JSDOM(
  '<!doctype html><html><head><meta name="theme-color" content="#fff"></head><body><div id="root"></div></body></html>',
  { url: `${origin}/learner/`, pretendToBeVisual: true },
);
const w = dom.window;
for (const k of [
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "sessionStorage",
  "localStorage",
  "DOMParser",
  "XMLSerializer",
  "Node",
  "Element",
  "HTMLElement",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "FileReader",
  "Blob",
  "URL",
  "requestAnimationFrame",
  "getComputedStyle",
]) {
  try {
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  } catch {}
}
globalThis.window = w;
globalThis.matchMedia = undefined;
w.matchMedia = undefined;
const realFetch = globalThis.fetch;
globalThis.fetch = (u, o) =>
  realFetch(typeof u === "string" && u.startsWith("/") ? origin + u : u, o);
w.sessionStorage.setItem("vtl-token", login.token);
w.scrollTo = () => {};
w.HTMLElement.prototype.scrollIntoView = () => {};
const errors = [];
const ce = console.error;
console.error = (...a) => {
  errors.push(a.map(String).join(" ").slice(0, 300));
};
w.addEventListener("error", (e) => errors.push("window error: " + e.message));
process.on("unhandledRejection", (e) => errors.push("unhandled: " + (e?.message || e)));

await import(`${ROOT}/web/learner/js/app.js`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const main = () => w.document.getElementById("main");
const go = async (hash, wait = 500) => {
  if (w.location.hash === hash) w.dispatchEvent(new w.HashChangeEvent("hashchange"));
  else w.location.hash = hash;
  await sleep(wait);
  return main()?.textContent || "";
};
await sleep(800);
const results = [];
const check = (name, ok, extra = "") => {
  results.push([ok, name, extra]);
};

check("shell rendered", !!w.document.querySelector(".sidebar"));
const $ = (sel) => w.document.querySelector(sel);
const btn = (txt, root = w.document) =>
  [...root.querySelectorAll("button, a.btn")].find((b) => b.textContent.trim().startsWith(txt));
const setVal = (el, v) => {
  el.value = v;
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
  el.dispatchEvent(new w.Event("change", { bubbles: true }));
};

for (const r of ["/trainer/tasks", "/trainer/help", "/"]) {
  const before = errors.length;
  const t = await go("#" + r, 700);
  check(
    `trainer route ${r}`,
    t.length > 30 && errors.length === before,
    errors.slice(before).join(" | "),
  );
}
{
  await go("#/trainer/tasks", 800);
  check(
    "trainer nav section visible",
    /Task manager/.test($(".sidebar").textContent) && /Help queue/.test($(".sidebar").textContent),
  );
  btn("New task").click();
  await sleep(300);
  setVal($("#tt-title"), "UI created task");
  setVal($("#tt-brief"), "Subnet a network.");
  const feat = $('.modal input[list="tt-feats"]');
  setVal(feat, "IPL-003");
  btn("Create task", $(".modal-foot")).click();
  await sleep(900);
  check(
    "trainer created a task through the UI",
    /UI created task/.test(main().textContent),
    main().textContent.slice(0, 160),
  );
  const link = [...w.document.querySelectorAll("a")].find((a) => /Submissions/.test(a.textContent));
  link.click();
  await sleep(800);
  check(
    "submissions page opens",
    /No one has started this task yet/.test(main().textContent),
    main().textContent.slice(0, 160),
  );
  const hq = await go("#/trainer/help", 800);
  check("help queue renders", /Help queue/.test(hq) && /Waiting/.test(hq), hq.slice(0, 100));
}

let fails = 0;
for (const [ok, name, extra] of results) {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  → " + extra}`);
}
console.log(
  `\n${results.length - fails}/${results.length} passed; console errors: ${errors.length}`,
);
errors.slice(0, 15).forEach((e) => console.log("  ERR", e));
server.close();
process.exit(fails ? 1 : 0);
