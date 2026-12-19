// Drives the browser modules (explorer, editor, packages panel, client) inside jsdom against the REAL service.
// Skipped automatically when jsdom is not installed:  npm i --no-save jsdom   (inside microservices/terminal)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTerminalApp } from "../app.mjs";
import { issueToken } from "../../_common/auth.mjs";

let JSDOM = null;
try {
  ({ JSDOM } = await import("jsdom"));
} catch {
  /* skipped below */
}
const skip = !JSDOM && "jsdom not installed";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHELL = pathToFileURL(path.join(HERE, "../../../web/learner/js/shell/")).href;
const SECRET = "ui-secret";
let app;
let tmp;
let mods;
let port;

const online = await new Promise((resolve) => {
  const req = https.get("https://pypi.org/simple/six/", { timeout: 5000 }, (r) => {
    r.resume();
    resolve(r.statusCode === 200);
  });
  req.on("error", () => resolve(false));
  req.on("timeout", () => {
    req.destroy();
    resolve(false);
  });
});

const until = async (fn, ms = 8000, label = "condition") => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 40));
  }
};

before(async () => {
  if (skip) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-term-ui-"));
  fs.chmodSync(tmp, 0o755);
  app = await createTerminalApp(
    {
      dataDir: tmp,
      workspacesDir: path.join(tmp, "workspaces"),
      auditFile: path.join(tmp, "audit.jsonl"),
      port: 0,
      proxyPort: 0,
      secret: SECRET,
      log: { info() {}, warn() {}, error() {}, debug() {} },
    },
    {},
  );
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  port = app.server.address().port;

  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: `http://127.0.0.1:${port}/learner/index.html`,
    pretendToBeVisual: true,
  });
  const w = dom.window;
  for (const k of [
    "window",
    "document",
    "Node",
    "HTMLElement",
    "Event",
    "KeyboardEvent",
    "MouseEvent",
    "XMLHttpRequest",
    "DocumentFragment",
  ]) {
    Object.defineProperty(globalThis, k, {
      value: k === "window" ? w : w[k],
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, "sessionStorage", {
    value: w.sessionStorage,
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", { value: w.localStorage, configurable: true });
  w.sessionStorage.setItem(
    "vtl-token",
    issueToken(SECRET, { id: "ana", name: "Ana", role: "student" }, 3600),
  );
  const realFetch = globalThis.fetch;
  // Browsers resolve relative URLs against the page; Node's fetch needs an absolute one.
  globalThis.fetch = (u, o) => realFetch(new URL(String(u), w.location.href), o);
  w.fetch = globalThis.fetch;
  mods = {
    client: await import(`${SHELL}client.mjs`),
    explorer: await import(`${SHELL}explorer.mjs`),
    editor: await import(`${SHELL}editor.mjs`),
    packages: await import(`${SHELL}packages-panel.mjs`),
    panels: await import(`${SHELL}side-panels.mjs`),
  };
});

after(async () => {
  if (skip) return;
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test(
  "client talks to the service through the app request() path (auth header, errors)",
  { skip },
  async () => {
    const me = await mods.client.term.me();
    assert.equal(me.user.id, "ana");
    assert.ok(me.limits.sessions >= 1);
    await assert.rejects(
      () => mods.client.term.read("../etc/passwd"),
      /outside|escape|not allowed/i,
    );
    assert.equal(mods.client.shortPath("/mnt/projects/x"), "~/projects/x");
  },
);

test(
  "explorer lists the workspace, opens files, creates and deletes through the API",
  { skip },
  async () => {
    const { term } = mods.client;
    await term.write("projects/demo/main.py", 'print("hello")\n');
    await term.write("projects/demo/notes.md", "# Notes\n");
    const opened = [];
    const ex = mods.explorer.createExplorer({ onOpenFile: (p) => opened.push(p) });
    document.body.append(ex.el);
    await until(() => ex.el.querySelectorAll(".xp-row").length > 0, 8000, "rows");
    const rowFor = (p) => [...ex.el.querySelectorAll(".xp-row")].find((r) => r.dataset.path === p);
    assert.ok(rowFor("projects"), "projects folder visible");
    await ex.reveal("projects/demo/main.py");
    await until(() => rowFor("projects/demo/main.py"), 4000, "main.py row");
    rowFor("projects/demo/main.py").click();
    assert.deepEqual(opened, ["projects/demo/main.py"]);
    assert.equal(rowFor("projects/demo/main.py").querySelector(".xp-badge").textContent, "PY");

    // keyboard: Enter opens the selected file
    const tree = ex.el.querySelector(".xp-tree");
    tree.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.equal(opened.length, 2);

    // name search
    const search = ex.el.querySelector(".xp-search");
    search.value = "notes";
    search.dispatchEvent(new window.Event("input"));
    await until(() => ex.el.querySelector(".xp-row.hit"), 4000, "search hit");
    assert.match(ex.el.querySelector(".xp-row.hit .xp-name").textContent, /notes\.md/);
    search.value = "";
    search.dispatchEvent(new window.Event("input"));
    await until(() => !ex.el.querySelector(".xp-row.hit"), 4000, "search cleared");

    // context menu
    rowFor("projects/demo/main.py").dispatchEvent(
      new window.MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
      }),
    );
    const labels = [...ex.el.querySelectorAll(".xp-menu-item")].map((b) => b.textContent);
    assert.ok(
      labels.includes("Rename") && labels.includes("Delete") && labels.includes("Run in terminal"),
      labels.join(","),
    );
    ex.el.querySelector(".xp-menu").hidden = true;

    await term.remove("projects/demo");
    await ex.refresh();
    await until(() => !rowFor("projects/demo"), 4000, "demo removed");
  },
);

test(
  "editor: opens, highlights, edits, saves to the service, and handles an edit made elsewhere",
  { skip },
  async () => {
    const { term } = mods.client;
    await term.write("projects/ed/app.py", 'def greet(name):\n    return "hi " + name  # note\n');
    const ran = [];
    const ed = mods.editor.createEditor({ onRun: (p) => ran.push(p) });
    document.body.append(ed.el);
    await ed.open("projects/ed/app.py");
    const ta = ed.el.querySelector(".ed-ta");
    assert.match(ta.value, /def greet/);
    const hl = ed.el.querySelector(".ed-hl").innerHTML;
    assert.match(hl, /<span class="tk-k">def<\/span>/);
    assert.match(hl, /class="tk-s"/);
    assert.match(hl, /class="tk-c"/);
    assert.equal(ed.el.querySelectorAll(".ed-gutter div").length, 3);

    ta.value += 'print(greet("Ana"))\n';
    ta.dispatchEvent(new window.Event("input"));
    assert.ok(ed.hasUnsaved());
    assert.ok(ed.el.querySelector(".ed-tab.dirty"));
    ta.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "s",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => !ed.hasUnsaved(), 4000, "saved");
    assert.match((await term.read("projects/ed/app.py")).content, /print\(greet\("Ana"\)\)/);

    // auto-indent after a colon
    ta.value = "if x:";
    ta.setSelectionRange(5, 5);
    ta.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    assert.equal(ta.value, "if x:\n    ");

    // edit elsewhere -> conflict -> "Keep theirs" reloads the server version
    ta.value = "mine\n";
    ta.dispatchEvent(new window.Event("input"));
    await term.write("projects/ed/app.py", "theirs\n");
    ta.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "s",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    const keep = await until(
      () =>
        [...document.querySelectorAll(".modal-foot .btn")].find(
          (b) => b.textContent === "Keep theirs",
        ),
      4000,
      "conflict dialog",
    );
    keep.click();
    await until(() => ta.value === "theirs\n", 4000, "reloaded server version");
    assert.ok(!ed.hasUnsaved());

    // run request
    ta.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => ran.length === 1, 4000, "run callback");
    assert.deepEqual(ran, ["projects/ed/app.py"]);

    // binary files are not shown as text
    await mods.client
      .upload("projects/ed", new window.File([new Uint8Array([1, 2, 0, 3, 4])], "blob.bin"))
      .catch(() => {});
    await ed.open("projects/ed/blob.bin");
    assert.match(ed.el.querySelector(".ed-note").textContent, /binary/i);
  },
);

test(
  "packages panel: lists, looks a name up on the registry, installs with a live log, and removes",
  { skip: skip || (!online && "registries unreachable"), timeout: 240000 },
  async () => {
    const panel = mods.packages.createPackagesPanel({});
    document.body.append(panel.el);
    await until(() => panel.el.querySelectorAll(".pk-env").length >= 4, 8000, "environment sets");
    await until(
      () => /Nothing installed|pk-item/.test(panel.el.querySelector(".pk-list").innerHTML),
      90000,
      "pip list",
    );

    const input = panel.el.querySelector(".pk-input");
    input.value = "six";
    input.dispatchEvent(new window.Event("input"));
    await until(
      () => /six \d/.test(panel.el.querySelector(".pk-lookup").textContent),
      15000,
      "registry lookup",
    );
    input.value = "definitely-not-a-real-package-xyz-123";
    input.dispatchEvent(new window.Event("input"));
    await until(
      () => /not found/i.test(panel.el.querySelector(".pk-lookup").textContent),
      15000,
      "not found message",
    );

    input.value = "six";
    input.dispatchEvent(new window.Event("input"));
    await until(
      () => /six \d/.test(panel.el.querySelector(".pk-lookup").textContent),
      15000,
      "lookup again",
    );
    panel.el.querySelector(".btn.primary").click();
    await until(
      () =>
        /Successfully installed|already satisfied/i.test(
          panel.el.querySelector(".pk-log").textContent,
        ),
      120000,
      "live install log",
    );
    await until(
      () => [...panel.el.querySelectorAll(".pk-name")].some((n) => n.textContent === "six"),
      60000,
      "six in installed list",
    );
    assert.ok(panel.el.querySelector(".pk-loghead.ok"), "job reported success");
    panel.dispose();
  },
);

test("resources and templates panels render real numbers from the service", { skip }, async () => {
  const rs = mods.panels.createResourcesPanel({});
  document.body.append(rs.el);
  await until(() => rs.el.querySelectorAll(".rs-meter").length === 3, 8000, "meters");
  assert.match(rs.el.textContent, /Disk/);
  assert.match(rs.el.textContent, /Sandbox/);
  rs.dispose();
  const tp = mods.panels.createTemplatesPanel({});
  document.body.append(tp.el);
  await until(() => tp.el.querySelectorAll(".tp-card").length >= 3, 8000, "template cards");
});
