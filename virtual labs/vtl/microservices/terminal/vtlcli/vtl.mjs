#!/usr/bin/env node
// `vtl` — the lab's command line, available in every terminal. Talks to the VTL core (labs) and the terminal service (environments, quota).
// Uses the short-lived token placed in VTL_TOKEN for this session. Zero dependencies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";

const API = (process.env.VTL_API || "").replace(/\/$/, "");
const TAPI = (process.env.VTL_TERMINAL_API || "").replace(/\/$/, "");
const TOKEN = process.env.VTL_TOKEN || "";
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = (s) => c("1", s);
const dim = (s) => c("2", s);
const green = (s) => c("32", s);
const red = (s) => c("31", s);
const cyan = (s) => c("36", s);
const yellow = (s) => c("33", s);

async function call(base, method, path, body) {
  if (!base) throw new Error("This terminal has no connection to the lab (VTL_API is not set).");
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}
const lab = (m, p, b) => call(API, m, p, b);
const term = (m, p, b) => call(TAPI, m, p, b);

function table(rows, headers) {
  const all = [headers, ...rows].map((r) => r.map((x) => String(x ?? "")));
  const w = headers.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  all.forEach((r, ri) => {
    const line = r
      .map((x, i) => x.padEnd(w[i]))
      .join("  ")
      .trimEnd();
    console.log(ri === 0 ? bold(line) : line);
  });
}

const fmtBytes = (n) =>
  n >= 1073741824
    ? `${(n / 1073741824).toFixed(1)} GB`
    : n >= 1048576
      ? `${(n / 1048576).toFixed(1)} MB`
      : `${Math.round(n / 1024)} KB`;

function parseKv(args) {
  const out = {};
  const flags = new Set();
  for (const a of args) {
    if (a.startsWith("--")) {
      flags.add(a.slice(2));
      continue;
    }
    const i = a.indexOf("=");
    if (i < 1) throw new Error(`Inputs look like name=value. Got: ${a}`);
    out[a.slice(0, i)] = a.slice(i + 1);
  }
  return { input: out, flags };
}

const HELP = `${bold("vtl")} — the lab command line

  ${cyan("vtl whoami")}                      who you are and your limits
  ${cyan("vtl ls")} [text]                   list lab exercises (filter by words or area)
  ${cyan("vtl info")} ID                     show an exercise and its inputs
  ${cyan("vtl run")} ID name=value … [--json]  run an exercise
  ${cyan("vtl env list")}                    ready-made package sets
  ${cyan("vtl env install")} NAME            install a set into this workspace (pip/npm)
  ${cyan("vtl env status")}                  what is installed
  ${cyan("vtl templates")}                   starter projects
  ${cyan("vtl new")} [TEMPLATE] [folder]     create a starter project in ~/projects (no name: list them)
  ${cyan("vtl init")} [folder] [--node|--python|--web]  start a project as a Git repository (README, .gitignore, first commit)
  ${cyan("vtl serve")} [folder] [port]       serve a folder as a website on your own port ($PORT)
  ${cyan("vtl preview")} [port]              open your running app in the browser preview
  ${cyan("vtl ports")}                       the ports your programs are listening on
  ${cyan("vtl edit")} FILE                   open a file in the editor beside the terminal
  ${cyan("vtl quota")}                       disk and memory use
  ${cyan("vtl doctor")}                      check that tools and the network work
  ${cyan("vtl sessions")}                    your open terminals
`;

const commands = {
  async help() {
    console.log(HELP);
  },

  async whoami() {
    const me = await term("GET", "/me");
    console.log(`${bold(me.user.name)} (${me.user.id}, ${me.user.role})`);
    console.log(`Terminals: ${me.sessions.length} open of ${me.limits.sessions} allowed`);
    console.log(`Disk: ${fmtBytes(me.quota.usedBytes)} of ${fmtBytes(me.quota.quotaBytes)}`);
    console.log(
      `Sandbox: ${me.sandbox.profile}${me.sandbox.profile === "none" ? yellow("  (development mode, not isolated)") : ""}`,
    );
    console.log(
      `Network: ${me.egress.mode === "proxy" ? `package registries and a short allow-list only (${me.egress.allowedHosts.length} hosts)` : me.egress.mode}`,
    );
  },

  async ls(args) {
    const q = args.join(" ").toLowerCase();
    const list = await lab("GET", "/services");
    const rows = list
      .filter(
        (s) => !q || `${s.id} ${s.title} ${s.lab} ${s.summary || ""}`.toLowerCase().includes(q),
      )
      .slice(0, 80);
    if (!rows.length) {
      console.log("Nothing matches. Try fewer words.");
      return;
    }
    table(
      rows.map((s) => [s.id, s.lab, s.title]),
      ["ID", "AREA", "EXERCISE"],
    );
    if (list.length > rows.length && !q)
      console.log(
        dim(`\nShowing ${rows.length} of ${list.length}. Add a word to narrow: vtl ls subnet`),
      );
  },

  async info([id]) {
    if (!id) throw new Error("Usage: vtl info ID");
    const s = (await lab("GET", "/services")).find((x) => x.id === id.toUpperCase());
    if (!s) throw new Error(`No exercise ${id}`);
    console.log(`${bold(s.id)}  ${s.title}\n${s.summary || ""}\n`);
    table(
      (s.fields || []).map((f) => [
        f.name,
        f.type,
        f.default === undefined ? "" : JSON.stringify(f.default).slice(0, 40),
        f.label || "",
      ]),
      ["INPUT", "TYPE", "DEFAULT", "MEANING"],
    );
  },

  async run([id, ...rest]) {
    if (!id) throw new Error("Usage: vtl run ID name=value …");
    const { input, flags } = parseKv(rest);
    const r = await lab("POST", `/services/${id.toUpperCase()}/run`, { input });
    if (flags.has("json")) {
      console.log(JSON.stringify(r.result, null, 2));
      return;
    }
    console.log(green(`✓ ${r.id} finished in ${r.ms} ms (attempt ${r.attempt})`));
    console.log(JSON.stringify(r.result, null, 2).slice(0, 6000));
  },

  async env([sub = "list", name]) {
    const { environments } = await term("GET", "/packages/environments");
    if (sub === "list") {
      table(
        environments.map((e) => [e.id, e.manager, `~${e.sizeMb} MB`, e.summary]),
        ["SET", "USES", "SIZE", "WHAT YOU GET"],
      );
      console.log(dim("\nInstall one:  vtl env install ml"));
      return;
    }
    if (sub === "status") {
      const py = spawnSync("python", ["-m", "pip", "list", "--format=freeze"], {
        encoding: "utf8",
      });
      const pkgs = (py.stdout || "").split("\n").filter(Boolean).length;
      console.log(
        `Python packages in this environment: ${pkgs}${py.status === 0 ? "" : " (no virtual environment yet: run vtl env install <set>)"}`,
      );
      const home = process.env.HOME;
      for (const d of fs.existsSync(`${home}/projects`) ? fs.readdirSync(`${home}/projects`) : []) {
        const pj = `${home}/projects/${d}/package.json`;
        if (fs.existsSync(pj)) {
          try {
            const j = JSON.parse(fs.readFileSync(pj, "utf8"));
            console.log(
              `npm project projects/${d}: ${Object.keys({ ...j.dependencies, ...j.devDependencies }).length} dependencies`,
            );
          } catch {
            /* skip */
          }
        }
      }
      return;
    }
    if (sub !== "install") throw new Error("Usage: vtl env list | install NAME | status");
    const e = environments.find((x) => x.id === name);
    if (!e) throw new Error(`No set called "${name}". Run: vtl env list`);
    console.log(
      `Installing ${bold(e.title)} (${e.manager}, about ${e.sizeMb} MB). Press Ctrl+C to stop.`,
    );
    let cmd;
    let args;
    if (e.manager === "pip") {
      if (!fs.existsSync(`${process.env.HOME}/.venv/bin/python`)) {
        console.log(dim("Creating your Python environment first…"));
        const v = spawnSync("python3", ["-m", "venv", `${process.env.HOME}/.venv`], {
          stdio: "inherit",
        });
        if (v.status !== 0) throw new Error("Could not create the Python environment");
      }
      cmd = `${process.env.HOME}/.venv/bin/python`;
      args = [
        "-m",
        "pip",
        "install",
        ...(e.indexUrl
          ? ["--index-url", e.indexUrl, "--extra-index-url", "https://pypi.org/simple"]
          : []),
        ...e.packages,
      ];
    } else {
      cmd = "npm";
      args = ["install", ...(e.dev ? ["--save-dev"] : []), ...e.packages];
      if (!fs.existsSync("package.json"))
        console.log(
          yellow("Tip: run this inside a project folder that has a package.json (npm init -y)."),
        );
    }
    const r = spawnSync(cmd, args, { stdio: "inherit" });
    if (r.status === 0) console.log(green(`\n✓ ${e.title} is ready.`));
    else process.exitCode = r.status || 1;
  },

  async templates() {
    const { templates } = await term("GET", "/workspace/templates");
    table(
      templates.map((t) => [t.id, t.files, (t.needs || []).join(", ") || "-", t.summary]),
      ["TEMPLATE", "FILES", "NEEDS", "WHAT IT IS"],
    );
    console.log(dim("\nCreate one:  vtl new python-scipy my-stats"));
  },

  async new(args) {
    const flags = args.filter((a) => a.startsWith("--"));
    const [tpl, folder] = args.filter((a) => !a.startsWith("--"));
    if (!tpl) {
      await commands.templates();
      return;
    }
    const r = await term("POST", `/workspace/templates/${tpl}`, {
      name: folder,
      ...(flags.includes("--git")
        ? { git: true }
        : flags.includes("--no-git")
          ? { git: false }
          : {}),
    });
    console.log(green(`✓ Created ${r.path} (${r.files} files)`));
    if (r.gitInit)
      console.log(
        `  Git: ${r.gitInit.message || (r.gitInit.ok ? "repository created" : "could not start a repository")}`,
      );
    if (r.needs?.length)
      console.log(`Needs: ${r.needs.join(", ")}  →  vtl env install ${r.needs[0]}`);
    console.log(`Next:  cd ${r.path}${r.run ? ` && ${r.run}` : ""}`);
    if (!r.gitInit) console.log(dim("Make it a Git repository:  vtl init  (inside the folder)"));
  },

  // A new project as a Git repository: folder, README, .gitignore, optional language starter, first commit.
  async init(args) {
    const flags = new Set(args.filter((a) => a.startsWith("--")).map((a) => a.slice(2)));
    const target = args.find((a) => !a.startsWith("--")) || ".";
    const home = process.env.HOME;
    const dir = path.resolve(process.cwd(), target);
    if (!dir.startsWith(`${home}/`))
      throw new Error("Create projects inside your workspace (your home folder).");
    fs.mkdirSync(dir, { recursive: true });
    const name = path.basename(dir);
    const put = (f, text) => {
      const p = path.join(dir, f);
      if (!fs.existsSync(p)) {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, text);
        console.log(`  + ${f}`);
      }
    };
    const git = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
    if (git("rev-parse", "--git-dir").status === 0 && fs.existsSync(path.join(dir, ".git")))
      console.log(yellow(`${name} is already a Git repository.`));
    else {
      const r = git("init", "-q", "-b", "main");
      if (r.status !== 0) throw new Error(`git init failed: ${(r.stderr || "").trim()}`);
      console.log(green(`✓ Initialised a Git repository in ${path.relative(home, dir) || "~"}`));
    }
    put("README.md", `# ${name}\n\nWhat this project does and how to run it.\n`);
    put(".gitignore", "node_modules/\n.venv/\n__pycache__/\n*.pyc\n.env\n.DS_Store\n");
    if (flags.has("node")) {
      put(
        "package.json",
        `${JSON.stringify({ name: name.toLowerCase().replace(/[^a-z0-9-_.]/g, "-"), version: "1.0.0", private: true, main: "index.js", scripts: { start: "node index.js", test: "node --test" } }, null, 2)}\n`,
      );
      put(
        "index.js",
        `const http = require('http');\nconst port = process.env.PORT || 3000; // $PORT is your own port in the shared lab\nhttp.createServer((req, res) => res.end('Hello from ${name}\\n')).listen(port, '0.0.0.0', () => console.log('Running on port ' + port));\n`,
      );
    } else if (flags.has("python")) {
      put(
        "app.py",
        `import os\nfrom http.server import BaseHTTPRequestHandler, HTTPServer\n\n\nclass H(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200)\n        self.send_header('Content-Type', 'text/plain')\n        self.end_headers()\n        self.wfile.write(b'Hello from ${name}\\n')\n\n\nif __name__ == '__main__':\n    port = int(os.environ.get('PORT', 8000))  # $PORT is your own port in the shared lab\n    print('Running on port', port)\n    HTTPServer(('0.0.0.0', port), H).serve_forever()\n`,
      );
      put("requirements.txt", "");
    } else if (flags.has("web")) {
      put(
        "index.html",
        `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${name}</title><link rel="stylesheet" href="style.css"></head>\n<body><h1>${name}</h1><script src="script.js"></script></body></html>\n`,
      );
      put("style.css", "body { font-family: system-ui, sans-serif; margin: 2rem; }\n");
      put("script.js", "console.log('hello');\n");
    }
    git("add", "-A");
    const c = git("commit", "-q", "-m", "Initial commit");
    if (c.status === 0) console.log(green("✓ First commit made."));
    else if (/nothing to commit/i.test(`${c.stdout}${c.stderr}`))
      console.log(dim("Nothing new to commit."));
    else console.log(yellow(`Could not commit: ${(c.stderr || c.stdout).trim()}`));
    console.log(
      `\nNext:  ${dir === process.cwd() ? "" : `cd ${path.relative(process.cwd(), dir)} && `}git status   ·   git log --oneline   ·   git remote add origin <url>  (GitHub is reachable for push and pull)`,
    );
  },

  async ports() {
    const r = await term("GET", "/ports");
    if (!r.ports.length) {
      console.log("Nothing is listening yet. Start your app, for example:  PORT=$PORT npm start");
      console.log(
        `Your own port is ${bold(process.env.PORT || String(r.preview?.yourPort || ""))} ($PORT).`,
      );
      return;
    }
    table(
      r.ports.map((p) => [p.port, p.comm, p.pid]),
      ["PORT", "PROGRAM", "PID"],
    );
    console.log(dim("\nOpen one in the browser:  vtl preview <port>"));
  },

  async preview([portArg]) {
    const r = await term("GET", "/ports");
    let port = portArg ? Number(portArg) : r.ports[0]?.port;
    if (!port)
      throw new Error(
        `Nothing is listening yet. Start your app first (it should use port ${process.env.PORT || "$PORT"}).`,
      );
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw new Error("Give a port between 1024 and 65535");
    if (!r.ports.some((p) => p.port === port))
      console.log(
        yellow(`Nothing is listening on port ${port} yet. The preview opens and waits for it.`),
      );
    process.stdout.write(`\x1b]777;vtl;preview=${port}\x07`);
    console.log(
      green(`✓ Preview for port ${port} opened beside this terminal.`) +
        dim("  (Preview button, ↗ for a new tab)"),
    );
  },

  // A tiny static web server for HTML/CSS/JS projects. Needs nothing installed.
  async serve(args) {
    const dirArg = args.find((a) => !/^\d+$/.test(a) && !a.startsWith("--")) || ".";
    const portArg = args.find((a) => /^\d+$/.test(a));
    const root = path.resolve(process.cwd(), dirArg);
    if (!root.startsWith(`${process.env.HOME}/`) && root !== process.env.HOME)
      throw new Error("Serve a folder inside your workspace.");
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory())
      throw new Error(`No such folder: ${dirArg}`);
    const port = Number(portArg || process.env.PORT || 8000);
    const TYPES = {
      ".html": "text/html; charset=utf-8",
      ".htm": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".mjs": "text/javascript; charset=utf-8",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".gif": "image/gif",
      ".webp": "image/webp",
      ".ico": "image/x-icon",
      ".txt": "text/plain; charset=utf-8",
      ".md": "text/plain; charset=utf-8",
      ".wasm": "application/wasm",
      ".woff2": "font/woff2",
    };
    const server = http.createServer((req, res) => {
      let p;
      try {
        p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      } catch {
        res.writeHead(400);
        res.end("Bad request");
        return;
      }
      let file = path.join(root, p);
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      try {
        if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
      } catch {
        /* 404 below */
      }
      fs.readFile(file, (err, data) => {
        const code = err ? 404 : 200;
        console.log(`${req.method} ${p} ${code}`);
        if (err) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end(`Not found: ${p}\n`);
          return;
        }
        res.writeHead(200, {
          "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-cache",
        });
        res.end(req.method === "HEAD" ? undefined : data);
      });
    });
    server.on("error", (e) => {
      console.error(
        red(
          e.code === "EADDRINUSE"
            ? `Port ${port} is taken. Your own port is ${process.env.PORT || "(see $PORT)"}: vtl serve ${dirArg} ${process.env.PORT || ""}`
            : e.message,
        ),
      );
      process.exit(1);
    });
    server.listen(port, "0.0.0.0", () => {
      console.log(
        green(`Serving ${path.relative(process.env.HOME, root) || "~"} on port ${port}`) +
          dim("  (Ctrl+C to stop)"),
      );
      process.stdout.write(`\x1b]777;vtl;preview=${port}\x07`);
    });
    for (const sig of ["SIGINT", "SIGTERM"])
      process.on(sig, () => {
        server.close();
        process.exit(0);
      });
    await new Promise(() => {});
  },

  async edit([file]) {
    if (!file) throw new Error("Usage: vtl edit FILE");
    const home = process.env.HOME;
    const abs = file.startsWith("/") ? file : `${process.cwd()}/${file}`;
    if (!abs.startsWith(home)) throw new Error("Only files inside your workspace can be opened.");
    process.stdout.write(`\x1b]777;vtl;open=${abs.slice(home.length + 1)}\x07`);
    console.log(dim(`Opening ${abs.slice(home.length + 1)} in the editor…`));
  },

  async quota() {
    const me = await term("GET", "/me");
    const q = me.quota;
    const pct = Math.round((q.usedBytes / q.quotaBytes) * 100);
    console.log(
      `Disk   ${fmtBytes(q.usedBytes)} of ${fmtBytes(q.quotaBytes)} (${pct >= 90 ? red(`${pct}%`) : `${pct}%`})${q.truncated ? " (estimate)" : ""}`,
    );
    console.log(
      `Memory ${fmtBytes(me.resources.rssBytes)} now, limit ${me.limits.memLimitMb} MB per terminal`,
    );
    console.log(`CPU    ${me.resources.cpuSec} s used by your running programs`);
    const net = me.egress.usage;
    if (net)
      console.log(
        `Downloads ${fmtBytes(net.bytes)} of ${fmtBytes(net.quotaBytes)}; ${net.denied} blocked request${net.denied === 1 ? "" : "s"}`,
      );
    if (pct >= 80)
      console.log(
        yellow("\nTip: du -sh ~/* ~/.cache 2>/dev/null | sort -h  shows what takes space."),
      );
  },

  async doctor() {
    const checks = [];
    const sh = (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 8000 });
      return r.status === 0 ? (r.stdout || r.stderr).trim().split("\n")[0] : null;
    };
    checks.push(["node", sh("node", ["-v"])]);
    checks.push(["npm", sh("npm", ["-v"])]);
    checks.push(["python", sh("python3", ["--version"])]);
    checks.push([
      "virtual env",
      fs.existsSync(`${process.env.HOME}/.venv/bin/python`) ? "present" : null,
    ]);
    checks.push(["git", sh("git", ["--version"])]);
    let reg = null;
    try {
      const r = await fetch("https://registry.npmjs.org/lodash/latest", {
        signal: AbortSignal.timeout(8000),
      });
      reg = r.ok ? "reachable" : `HTTP ${r.status}`;
    } catch (e) {
      reg = null;
    }
    checks.push(["npm registry", reg]);
    let pyp = null;
    try {
      const r = await fetch("https://pypi.org/pypi/pip/json", {
        signal: AbortSignal.timeout(8000),
      });
      pyp = r.ok ? "reachable" : `HTTP ${r.status}`;
    } catch {
      pyp = null;
    }
    checks.push(["PyPI", pyp]);
    let labs = null;
    try {
      await lab("GET", "/services");
      labs = "reachable";
    } catch (e) {
      labs = null;
    }
    checks.push(["lab API", labs]);
    checks.push(["cpu / memory", `${os.cpus().length} cpu, ${fmtBytes(os.totalmem())} on host`]);
    for (const [name, v] of checks)
      console.log(`${v ? green("✓") : red("✗")} ${name.padEnd(14)} ${v || red("not available")}`);
    if (checks.some(([n, v]) => !v && ["npm registry", "PyPI"].includes(n)))
      console.log(
        dim(
          "\nIf the registries fail: the network allow-list may be off or the lab has no internet. Tell your trainer.",
        ),
      );
  },

  async sessions() {
    const { sessions } = await term("GET", "/sessions");
    table(
      sessions.map((s) => [s.id, s.name, s.profile, s.state, s.cwd || ""]),
      ["ID", "NAME", "KIND", "STATE", "FOLDER"],
    );
  },
};

const [cmd = "help", ...args] = process.argv.slice(2);
const fn = commands[cmd] || (cmd === "--help" || cmd === "-h" ? commands.help : null);
if (!fn) {
  console.error(red(`Unknown command "${cmd}".`));
  console.error(HELP);
  process.exit(2);
}
try {
  await fn(args);
} catch (e) {
  console.error(red(`vtl: ${e.message}`));
  process.exit(1);
}
