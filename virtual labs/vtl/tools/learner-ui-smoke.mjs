// Browser-free UI check: loads the real learner app into jsdom against a live server and drives it.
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
    body: JSON.stringify({ username: process.argv[2] || "student1", password: "vtl-dev" }),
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
const routes = [
  "/",
  "/labs",
  "/labs/IPLAB",
  "/feature/IPL-003",
  "/tracks",
  "/tracks/networking-core",
  "/tasks",
  "/review",
  "/journal",
  "/history",
  "/portfolio",
  "/planner",
  "/achievements",
  "/insights",
  "/quizzes",
  "/glossary",
  "/skills",
  "/summary",
  "/terminal",
  "/help-requests",
  "/search",
  "/collections",
  "/streak",
  "/quiz-history",
  "/snapshots",
  "/reference",
  "/inbox",
  "/settings",
  "/help",
  "/nope",
];
for (const r of routes) {
  const before = errors.length;
  const t = await go("#" + r, 700);
  const bad = /could not load|Try again/.test(t) && r !== "/nope";
  check(
    `route ${r}`,
    t.length > 40 && !bad && errors.length === before,
    bad ? t.slice(0, 160) : errors.slice(before).join(" | "),
  );
}

// workbench: run IPL-003 through the real form and button
await go("#/feature/IPL-003", 700);
const runBtn = [...w.document.querySelectorAll(".wb-actions .btn.primary")][0];
check("run button present", !!runBtn);
runBtn.click();
await sleep(900);
const resTxt = w.document.querySelector(".result")?.textContent || "";
check("result rendered after run", resTxt.length > 30, resTxt.slice(0, 120));
const status = w.document.querySelector(".wb-status")?.textContent;
check("status says done", /Done in/.test(status || ""), status);
// bad input shows the server error
const cidr = w.document.querySelector('input[name="cidr"]');
if (cidr) {
  cidr.value = "999.1.1.1/8";
  cidr.dispatchEvent(new w.Event("input", { bubbles: true }));
  runBtn.click();
  await sleep(800);
}
check(
  "server rejection shown",
  /rejected|Invalid/.test(w.document.querySelector(".callout.bad")?.textContent || ""),
  w.document.querySelector(".callout.bad")?.textContent,
);
// svg feature
await go("#/feature/IPL-109", 700);
w.document.querySelector(".wb-actions .btn.primary").click();
await sleep(1000);
check(
  "svg result sanitised and shown",
  !!w.document.querySelector(".svg-frame svg") && !w.document.querySelector(".svg-frame script"),
  w.document.querySelector(".result")?.textContent.slice(0, 100),
);
// history now has entries
const h = await go("#/history", 700);
check("history lists runs", /IPL-003/.test(h), h.slice(0, 120));
// dashboard reflects
const d = await go("#/", 700);
check("dashboard shows runs", /Total runs/.test(d) && !/No runs yet/.test(d), d.slice(0, 160));
// review page has cards
const rv = await go("#/review", 700);
check("review page ok", /Spaced review/.test(rv));
// palette
w.document.dispatchEvent(
  new w.KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
);
await sleep(500);
check("palette opens", !!w.document.querySelector(".palette"));
const inp = w.document.querySelector(".palette input");
if (inp) {
  inp.value = "ipl-003";
  inp.dispatchEvent(new w.Event("input"));
  await sleep(100);
}
check(
  "palette finds feature",
  /IPL-003/.test(w.document.querySelector(".palette ul")?.textContent || ""),
);
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

const $ = (sel) => w.document.querySelector(sel);
const btn = (txt, root = w.document) =>
  [...root.querySelectorAll("button, a.btn")].find((b) => b.textContent.trim().startsWith(txt));
const setVal = (el, v) => {
  el.value = v;
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
  el.dispatchEvent(new w.Event("change", { bubbles: true }));
};
// journal
await go("#/journal", 600);
btn("New note").click();
await sleep(200);
setVal($("#nt"), "Subnet trick");
setVal($("#nb"), "**/26** has 64 addresses");
setVal($("#ng"), "ip, masks");
btn("Save note", $(".modal")).click();
await sleep(700);
check(
  "journal note created",
  /Subnet trick/.test(main().textContent) && /#masks/.test(main().textContent),
  main().textContent.slice(0, 200),
);
// planner
await go("#/planner", 600);
btn("Plan a session").click();
await sleep(200);
setVal($("#p-title"), "Drill VLSM");
setVal($("#p-feat"), "ipl-015");
btn("Add to plan", $(".modal")).click();
await sleep(700);
check(
  "planner item added",
  /Drill VLSM/.test(main().textContent),
  main().textContent.slice(0, 200),
);
// settings dark theme
await go("#/settings", 600);
const th = $("#th");
setVal(th, "dark");
await sleep(600);
check(
  "dark theme applied",
  w.document.documentElement.dataset.theme === "dark",
  w.document.documentElement.dataset.theme,
);
setVal($("#th"), "light");
await sleep(400);
// preset + favourite on workbench
await go("#/feature/IPL-003", 700);
btn("Save", $(".preset-row")).click();
await sleep(250);
setVal($(".modal input"), "Office /26");
btn("Save", $(".modal-foot")).click();
await sleep(700);
check(
  "preset saved and selectable",
  /Office \/26/.test($(".preset-row select").textContent),
  $(".preset-row select").textContent,
);
btn("Favourite").click();
await sleep(500);
check("favourite toggled", $(".page .fav-btn").getAttribute("aria-pressed") === "true");
// task flow through the UI
const base = origin + "/api/v1/learner";
const tr = await (
  await fetch(`${origin}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "trainer1", password: "vtl-dev" }),
  })
).json();
const task = await (
  await fetch(base + "/trainer/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + tr.token },
    body: JSON.stringify({
      title: "UI task",
      brief: "Run subnetting once.",
      requirements: [{ featureId: "IPL-002", minRuns: 1 }],
      reflectionMinChars: 10,
    }),
  })
).json();
await go("#/tasks", 700);
check("task listed", /UI task/.test(main().textContent));
await go(`#/tasks/${task.id}`, 700);
btn("Start task").click();
await sleep(800);
check("task started", /In progress/.test(main().textContent), main().textContent.slice(0, 200));
await fetch(`${origin}/api/v1/services/IPL-002/run`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer " + login.token },
  body: JSON.stringify({ input: {} }),
});
await go(`#/tasks/${task.id}`, 700);
check(
  "requirement met after run",
  /1 of 1 met/.test(main().textContent),
  main().textContent.slice(0, 300),
);
setVal($("#refl"), "I ran the subnetting engine and checked the ranges.");
btn("Submit for review").click();
await sleep(300);
btn("Submit", $(".modal-foot")).click();
await sleep(900);
check(
  "task submitted",
  /Awaiting your trainer/.test(main().textContent),
  main().textContent.slice(0, 300),
);
// portfolio: save evidence from the workbench then see it
await go("#/feature/IPL-003", 700);
check(
  "draft restored the earlier bad input",
  $('input[name="cidr"]').value === "999.1.1.1/8",
  $('input[name="cidr"]').value,
);
btn("Reset").click();
await sleep(100);
w.document.querySelector(".wb-actions .btn.primary").click();
await sleep(900);
btn("Save as evidence").click();
await sleep(200);
btn("Save evidence", $(".modal-foot")).click();
await sleep(900);
await go("#/portfolio", 800);
check(
  "portfolio shows submission",
  /IPL-003-practice/.test(main().textContent),
  main().textContent.slice(0, 200),
);
// notifications raised
await go("#/inbox", 600);
check(
  "inbox has notifications",
  /Achievement unlocked|New task/.test(main().textContent),
  main().textContent.slice(0, 200),
);
// keyboard: go-to sequence
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "g", bubbles: true }));
w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "l", bubbles: true }));
await sleep(500);
check("g l goes to labs", w.location.hash.startsWith("#/labs"), w.location.hash);

// ---- quizzes through the UI ----
await go("#/quizzes", 700);
check(
  "quizzes page lists track quizzes",
  /Networking foundations quiz/.test(main().textContent),
  main().textContent.slice(0, 160),
);
const startBtn = [...w.document.querySelectorAll(".track-card")]
  .find((c) => /Networking foundations quiz/.test(c.textContent))
  .querySelector("button.primary");
startBtn.click();
await sleep(900);
check(
  "quiz runner opened",
  /Question 1 of 8/.test(main().textContent) && w.location.hash.startsWith("#/quiz/"),
  w.location.hash + " " + main().textContent.slice(0, 100),
);
for (let i = 0; i < 8; i++) {
  const radio = $('input[type="radio"]');
  radio.checked = true;
  radio.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(40);
  const nxt = btn("Next");
  if (nxt && !nxt.disabled) {
    nxt.click();
    await sleep(40);
  }
}
btn("Submit quiz").click();
await sleep(300);
btn("Submit", $(".modal-foot")).click();
await sleep(1000);
check(
  "quiz graded with explanations",
  /correct · pass mark 70%/.test(main().textContent) &&
    w.document.querySelectorAll(".callout").length >= 8,
  main().textContent.slice(0, 200),
);
// placement
await go("#/quizzes", 600);
btn("Take the placement check").click();
await sleep(800);
check(
  "placement quiz has 19 questions",
  /Question 1 of 19/.test(main().textContent),
  main().textContent.slice(0, 80),
);
w.location.hash = "#/";
await sleep(300);
// glossary
await go("#/glossary", 600);
const gs = $('input[type="search"]');
setVal(gs, "subnet");
await sleep(500);
check(
  "glossary search filters",
  /Subnet mask/.test(main().textContent) && !/Brute force/.test(main().textContent),
  main().textContent.slice(0, 120),
);
btn("Flashcards").click();
await sleep(300);
btn("Show definition").click();
await sleep(200);
check("flashcard reveals a definition", /Practise in/.test(main().textContent));
// skills + summary
const sk = await go("#/skills", 800);
check("skills map shows labs", /By lab/.test(sk) && /Coverage/.test(sk), sk.slice(0, 120));
const sm = await go("#/summary", 800);
check(
  "practice summary says not official",
  /Not an official transcript/.test(sm) && /Practice by lab/.test(sm),
  sm.slice(0, 160),
);
// terminal
await go("#/terminal", 800);
const term = () => $(".term-input");
const typeCmd = async (c) => {
  term().value = c;
  term().dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await sleep(900);
};
await typeCmd("help");
check("terminal help", /Run a feature/.test($(".term-screen").textContent));
await typeCmd("ls IPLAB");
check("terminal ls", /IPL-003/.test($(".term-screen").textContent));
await typeCmd("run ipl-003 cidr=10.9.8.7/24 newPrefix=26");
check(
  "terminal run",
  /finished in/.test($(".term-screen").textContent) &&
    /result/i.test($(".term-screen").textContent),
  $(".term-screen").textContent.slice(-200),
);
await typeCmd("run IPL-003 nope=1");
check("terminal rejects unknown input", /Unknown input: nope/.test($(".term-screen").textContent));
await typeCmd("set newPrefix=27");
await typeCmd("again");
check("terminal set + again", /newPrefix=27/.test($(".term-screen").textContent));
await typeCmd("hist 3");
check("terminal hist", /IPL-003/.test($(".term-screen").textContent));
await typeCmd("bogus");
check("terminal unknown command", /Unknown command/.test($(".term-screen").textContent));
term().value = "run IPL-00";
term().dispatchEvent(new w.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
await sleep(100);
check("terminal tab completion lists ids", /IPL-002/.test($(".term-screen").textContent));
await typeCmd("goto labs");
check("terminal goto", w.location.hash === "#/labs", w.location.hash);
// lab report builder
await go("#/feature/IPL-003", 700);
btn("Reset").click();
await sleep(100);
w.document.querySelector(".wb-actions .btn.primary").click();
await sleep(900);
btn("Lab report").click();
await sleep(300);
check(
  "report builder opens with fields",
  !!$("#rp-aim") && /Lab report/.test($(".modal").textContent),
);
setVal($("#rp-obs"), "The /26 gave four subnets.");
let printed = false;
w.print = () => {
  printed = true;
};
btn("Print or save as PDF", $(".modal-foot")).click();
await sleep(300);
check(
  "report prints a static document",
  printed &&
    !!$(".print-root .report") &&
    /The \/26 gave four subnets/.test($(".print-root").textContent) &&
    !!$(".print-root table, .print-root .kv-grid"),
  $(".print-root")?.textContent.slice(0, 120),
);
w.dispatchEvent(new w.Event("afterprint"));
await sleep(100);
check(
  "print root cleaned up",
  !$(".print-root") && !w.document.body.classList.contains("printing"),
);
// offline queue
const { queueable, pending, clearQueue, net } = await import(
  `${ROOT}/web/learner/js/lib/offline.mjs`
);
net.set({ online: false });
const q1 = await queueable("time", { seconds: 30, featureId: "IPL-003" }, async () => {
  throw new Error("should not run");
});
check("offline write is queued, not sent", q1.queued === true && pending() === 1);
net.set({ online: true });
const { replay } = await import(`${ROOT}/web/learner/js/lib/offline.mjs`);
const sent = await replay();
check(
  "queue replays when online",
  sent === 1 && pending() === 0,
  `sent=${sent} pending=${pending()}`,
);

// close the lab-report dialog left open by the print step (Print keeps the dialog so the learner can print again)
while ($(".modal-backdrop")) {
  w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(80);
}
// ---- daily challenge card + rest day on the dashboard ----
const dash = await go("#/", 800);
check(
  "dashboard shows today's challenge",
  /Today’s challenge/.test(dash) && /\+10 XP|Challenge complete/.test(dash),
  dash.slice(0, 200),
);
btn("Take today as a rest day").click();
await sleep(600);
check(
  "rest day accepted",
  /Rest day set|rest day/i.test(w.document.querySelector(".toast-host")?.textContent || ""),
  w.document.querySelector(".toast-host")?.textContent,
);
// ---- help request through the UI ----
await go("#/feature/IPL-003", 700);
btn("Ask for help").click();
await sleep(300);
check("help dialog opens with the feature filled in", $("#hq-feat").value === "IPL-003");
setVal($("#hq-text"), "How do I choose the prefix for fifty hosts?");
btn("Send to trainer", $(".modal-foot")).click();
await sleep(900);
check(
  "help request created and thread shown",
  w.location.hash.startsWith("#/help-requests/") && /fifty hosts/.test(main().textContent),
  w.location.hash + main().textContent.slice(0, 120),
);
const trTok = (
  await (
    await fetch(`${origin}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "trainer1", password: "vtl-dev" }),
    })
  ).json()
).token;
const hid = w.location.hash.split("/").pop();
await fetch(`${origin}/api/v1/learner/trainer/help/${hid}/reply`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer " + trTok },
  body: JSON.stringify({ text: "Fifty hosts need six host bits, so use a /26." }),
});
await go(`#/help-requests/${hid}`, 700);
check("trainer reply visible in the thread", /use a \/26/.test(main().textContent));
await go("#/help-requests", 700);
check(
  "help list shows the answered state",
  /Answered/.test(main().textContent) && /New reply/.test(main().textContent),
  main().textContent.slice(0, 200),
);
// ---- global search ----
await go("#/search?q=subnet", 900);
check(
  "search finds features, glossary and tracks",
  /Features/.test(main().textContent) &&
    /Glossary/.test(main().textContent) &&
    /Learning tracks/.test(main().textContent),
  main().textContent.slice(0, 200),
);
check("search highlights matches safely", !!$("mark") && !$("main img"));
await go("#/search?q=xqzxqz", 700);
check("search says when nothing matches", /Nothing found/.test(main().textContent));
// ---- accessibility settings apply immediately ----
await go("#/settings", 700);
setVal($("#ct"), "high");
await sleep(500);
check("high contrast applied", w.document.documentElement.dataset.contrast === "high");
setVal($("#ff"), "readable");
await sleep(500);
check("readable font applied", w.document.documentElement.dataset.font === "readable");
const fsz = $("#fs");
fsz.value = "130";
fsz.dispatchEvent(new w.Event("input", { bubbles: true }));
await sleep(200);
check(
  "text size applied",
  w.document.documentElement.style.getPropertyValue("--font-scale") === "1.3",
  w.document.documentElement.style.getPropertyValue("--font-scale"),
);
fsz.dispatchEvent(new w.Event("change", { bubbles: true }));
await sleep(500);
setVal($("#ct"), "normal");
setVal($("#ff"), "system");
fsz.value = "100";
fsz.dispatchEvent(new w.Event("input", { bubbles: true }));
fsz.dispatchEvent(new w.Event("change", { bubbles: true }));
await sleep(500);
// ---- translated navigation ----
const i18n = await import(`${ROOT}/web/learner/js/lib/i18n.mjs`);
check(
  "nav labels come from the dictionary",
  /Dashboard/.test($(".sidebar").textContent) && /Help requests/.test($(".sidebar").textContent),
);

// ---- collections, streak calendar, checklist, certificate ----
await go("#/collections", 700);
btn("New collection").click();
await sleep(250);
setVal($(".modal input"), "Exam revision");
btn("Save", $(".modal-foot")).click();
await sleep(800);
check(
  "collection created",
  /Exam revision/.test(main().textContent),
  main().textContent.slice(0, 120),
);
const addIn = $('input[aria-label^="Add a feature to"]');
addIn.value = "IPL-003";
addIn.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
await sleep(800);
check(
  "feature added to the collection",
  /IPL-003/.test(main().textContent) && /1 feature/.test(main().textContent),
  main().textContent.slice(0, 200),
);
await go("#/feature/IPL-002", 700);
btn("Collections").click();
await sleep(500);
const cb = $('.modal input[type="checkbox"]');
cb.checked = true;
cb.dispatchEvent(new w.Event("change", { bubbles: true }));
await sleep(600);
while ($(".modal-backdrop")) {
  w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(80);
}
await go("#/collections", 700);
check(
  "picker added a second feature",
  /2 features/.test(main().textContent),
  main().textContent.slice(0, 200),
);
const sc = await go("#/streak", 800);
check(
  "streak calendar renders the month and rules",
  /Rest days this month/.test(sc) &&
    /How rest days work/.test(sc) &&
    w.document.querySelectorAll(".week-grid button").length >= 28,
  sc.slice(0, 120),
);
const dash2 = await go("#/", 800);
check(
  "getting-started checklist is shown with real progress",
  /Getting started/.test(dash2) && /Run your first feature/.test(dash2),
  dash2.slice(0, 200),
);
const { certificateNode } = await import(`${ROOT}/web/learner/js/components/certificate.mjs`);
const cert = certificateNode({
  name: "Test Learner",
  date: "2026-11-12",
  track: {
    title: "Networking foundations",
    total: 2,
    labs: ["IPLAB"],
    steps: [
      { featureId: "IPL-002", title: "A" },
      { featureId: "IPL-003", title: "B" },
    ],
  },
});
check(
  "certificate states it is not accredited",
  /not an accredited qualification/.test(cert.textContent) &&
    /Test Learner/.test(cert.textContent) &&
    /12 Nov 2026/.test(cert.textContent),
  cert.textContent.slice(0, 160),
);
const qh = await go("#/quiz-history", 700);
check("quiz history lists attempts", /Latest scores|No attempts yet/.test(qh));
const tsk = await go("#/trainer/tasks", 600);
check("trainer pages refuse a learner politely", /Trainers only/.test(tsk), tsk.slice(0, 80));

if ((process.argv[2] || "student1") === "trainer1") {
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

// ---- saved results ----
await go("#/feature/IPL-003", 700);
btn("Reset").click();
await sleep(100);
w.document.querySelector(".wb-actions .btn.primary").click();
await sleep(900);
btn("Save result").click();
await sleep(250);
setVal($(".modal textarea"), "four subnets");
btn("Save result", $(".modal-foot")).click();
await sleep(800);
const snaps = await go("#/snapshots", 800);
check(
  "saved result listed",
  /four subnets/.test(snaps) && /IPL-003/.test(snaps),
  snaps.slice(0, 160),
);
btn("Open").click();
await sleep(600);
check(
  "saved result opens with inputs and the formatted result",
  /Inputs/.test($(".modal").textContent) && !!$(".modal .result"),
  $(".modal")?.textContent.slice(0, 120),
);
while ($(".modal-backdrop")) {
  w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(80);
}
const trk = await go("#/tracks/networking-core", 800);
check(
  "track page shows primer and practice prompts",
  /Before you start/.test(trk) && /Try this:/.test(trk) && /A common slip/.test(trk),
  trk.slice(0, 140),
);

const ref = await go("#/reference?q=ssh", 700);
check(
  "reference search finds ports row",
  /Common TCP\/UDP ports/.test(ref) && /SSH/.test(ref) && !/Git commands/.test(ref),
  ref.slice(0, 140),
);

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
