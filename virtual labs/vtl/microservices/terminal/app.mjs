// Terminal microservice: HTTP API under /api/v1/terminal and the WebSocket at /ws/terminal/<session>.
import fs from "node:fs";
import {
  Router,
  createService,
  bad,
  forbidden,
  notFound,
  reply,
  sse,
  send,
  tooMany,
  unauthorized as unauthorizedError,
} from "../_common/http.mjs";
import { makeAuthenticator, verifyToken, bearerFrom } from "../_common/auth.mjs";
import { acceptUpgrade, refuse } from "../_common/ws.mjs";
import { createLogger } from "../_common/log.mjs";
import { Bucket } from "../_common/ratelimit.mjs";
import { loadConfig, limitsFor } from "./config.mjs";
import { Audit } from "./audit.mjs";
import { EgressProxy } from "./egress.mjs";
import { TerminalManager } from "./manager.mjs";
import { Files } from "./files.mjs";
import { PackageService, PRESETS } from "./packages.mjs";
import { applyTemplate, listTemplates, resetWorkspace } from "./workspace.mjs";
import { describeProfile } from "./sandbox.mjs";
import { runSandboxed } from "./runner.mjs";
import { PreviewServer } from "./preview.mjs";

const API = "/api/v1/terminal";
const VERSION = "1.0.0";

export async function createTerminalApp(overrides = {}, env = process.env) {
  const cfg = loadConfig(env, overrides);
  const log = overrides.log || createLogger("terminal");
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const audit = new Audit(cfg.auditFile);
  const proxy =
    cfg.egressMode === "proxy"
      ? new EgressProxy({
          allowedHosts: cfg.allHosts,
          quotaBytesPerUser: cfg.egressBytesPerUserMb * 1048576,
          audit,
          log,
          allowPrivate: overrides.allowPrivateEgress,
        })
      : null;
  if (proxy) cfg.proxyPort = await proxy.listen(cfg.proxyPort);
  const manager = new TerminalManager({ cfg, audit, log, proxy });
  const preview = cfg.previewMode === "off" ? null : new PreviewServer({ cfg, manager, log });
  if (preview) {
    try {
      cfg.previewPort = await preview.listen(cfg.previewPort, cfg.previewHost);
    } catch (e) {
      log.warn("preview listener not started", { err: String(e) });
      cfg.previewPort = 0;
    }
  }
  const previewInfo = (user) => ({
    enabled: !!preview && !!cfg.previewPort,
    port: cfg.previewPort,
    publicBase: cfg.previewPublicBase,
    yourPort: manager.portFor(user),
  });
  const files = new Files({ manager, audit });
  const packages = new PackageService({ manager, audit, log, fetchJson: overrides.fetchJson });
  const baseAuth = makeAuthenticator({ secret: cfg.secret, serviceKey: cfg.serviceKey });
  // A preview key opens one learner's web app on the preview origin and nothing else: it must never work as an API token.
  const authenticate = async (req, url) => {
    const u = await baseAuth(req, url);
    if (u.scope === "preview") throw unauthorizedError();
    return u;
  };
  const createBucket = new Bucket(8, 0.2);
  const apiBucket = new Bucket(120, 40);
  const router = new Router();
  const staff = { roles: ["trainer", "admin"] };
  const admin = { roles: ["admin"] };
  const rl = (user) => {
    const r = apiBucket.take(user.id);
    if (!r.ok) throw tooMany("Slow down a little", r.retryAfterSec);
  };

  router.get(
    `${API}/health`,
    () => ({
      ok: true,
      service: "vtl-terminal",
      version: VERSION,
      ...manager.health(),
      egress: cfg.egressMode,
    }),
    { public: true },
  );

  router.get(`${API}/me`, async ({ user }) => {
    rl(user);
    const quota = await manager.quotaOf(user);
    return {
      user,
      limits: limitsFor(cfg, user.role),
      quota,
      sandbox: describeProfile(cfg),
      egress: {
        mode: cfg.egressMode,
        allowedHosts: cfg.egressMode === "proxy" ? cfg.allHosts : [],
        ...(proxy ? { usage: proxy.stats(user.id) } : {}),
      },
      sessions: manager.list(user),
      resources: await manager.resources(user.id),
      preview: previewInfo(user),
    };
  });

  // ---- sessions ----
  router.get(`${API}/sessions`, ({ user, query }) => ({
    sessions: manager.list(user, { all: query.all === "1" }),
  }));

  router.post(`${API}/sessions`, async ({ user, json }) => {
    rl(user);
    const c = createBucket.take(user.id);
    if (!c.ok) throw tooMany("You are opening terminals too quickly", c.retryAfterSec);
    const b = await json();
    if (b.profile === "python" || !b.profile || b.profile === "bash" || b.profile === "node") {
      /* validated in manager */
    }
    const s = await manager.create(user, {
      name: b.name,
      profile: b.profile || "bash",
      cols: b.cols,
      rows: b.rows,
      cwd: b.cwd,
    });
    return reply(201, s.info());
  });

  router.get(`${API}/sessions/:id`, ({ user, params }) => manager.access(user, params.id).info());

  router.patch(`${API}/sessions/:id`, async ({ user, params, json }) => {
    const s = manager.access(user, params.id, { write: true });
    const b = await json();
    if (typeof b.name === "string") s.name = b.name.trim().slice(0, 40) || s.name;
    if (typeof b.assist === "boolean") s.setAssist(b.assist, user.id);
    return s.info();
  });

  router.delete(`${API}/sessions/:id`, async ({ user, params }) =>
    manager.destroy(params.id, user),
  );

  router.get(`${API}/sessions/:id/scrollback`, ({ user, params, query }) => {
    const s = manager.access(user, params.id);
    if (s.owner.id !== user.id) audit.write(user.id, "session.review", s.id, { owner: s.owner.id });
    return { id: s.id, text: s.scrollbackText(Math.min(2000, Number(query.lines) || 200)) };
  });

  router.post(`${API}/sessions/:id/signal`, async ({ user, params, json }) => {
    const s = manager.access(user, params.id, { write: true });
    const { signal } = await json();
    if (!s.signal(String(signal))) throw bad("Unsupported signal");
    return { sent: signal };
  });

  // ---- preview: the learner's own running web apps ----
  router.get(`${API}/ports`, ({ user }) => {
    rl(user);
    return {
      ports: preview ? preview.ports(user.id, { fresh: true }) : [],
      preview: previewInfo(user),
    };
  });
  router.post(`${API}/preview`, async ({ user, json }) => {
    rl(user);
    if (!preview || !cfg.previewPort) throw bad("Preview is not enabled on this server");
    const b = await json();
    const port = Number(b.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw bad("Give a port between 1024 and 65535");
    if ([cfg.port, cfg.proxyPort, cfg.previewPort].includes(port))
      throw bad("That port belongs to the lab itself");
    const listening = preview.ports(user.id, { fresh: true }).some((p) => p.port === port);
    audit.write(user.id, "preview.open", String(port), { listening });
    return {
      path: preview.path(user, port, typeof b.path === "string" ? b.path : "/"),
      listening,
      ...previewInfo(user),
    };
  });

  // ---- files ----
  router.get(`${API}/files`, async ({ user, query }) => {
    rl(user);
    return files.list(user, query.path || "");
  });
  router.get(`${API}/files/content`, async ({ user, query }) => {
    rl(user);
    return files.read(user, query.path || "");
  });
  router.put(`${API}/files/content`, async ({ user, json }) => {
    rl(user);
    const b = await json(2_000_000);
    return files.write(user, b.path, b.content, { etag: b.etag, create: b.create !== false });
  });
  router.post(`${API}/files/mkdir`, async ({ user, json }) =>
    files.mkdir(user, (await json()).path),
  );
  router.post(`${API}/files/move`, async ({ user, json }) => {
    const b = await json();
    return files.move(user, b.from, b.to, { copy: !!b.copy });
  });
  router.delete(`${API}/files`, async ({ user, query }) => files.remove(user, query.path || ""));
  router.post(`${API}/files/exec`, async ({ user, json }) => {
    const b = await json();
    return files.chmodExec(user, b.path, !!b.on);
  });
  router.get(`${API}/files/search`, async ({ user, query }) => {
    rl(user);
    return files.search(user, query.q || "", { content: query.content === "1" });
  });
  router.post(`${API}/files/upload`, async ({ user, query, raw }) => {
    rl(user);
    const body = await raw(cfg.uploadLimitMb * 1048576 + 1024);
    return reply(201, await files.upload(user, query.dir || "projects", query.name || "", body));
  });
  router.get(`${API}/files/download`, async ({ user, query, res }) => {
    const d = await files.download(user, query.path || "");
    audit.write(user.id, "file.download", query.path || "", {});
    res.writeHead(200, {
      "Content-Type": d.type,
      "Content-Disposition": `attachment; filename="${encodeURIComponent(d.name)}"`,
      "Cache-Control": "no-store",
      ...(d.size !== undefined ? { "Content-Length": d.size } : {}),
    });
    res.on("close", () => d.kill?.());
    d.stream.pipe(res);
  });

  // ---- workspace ----
  router.get(`${API}/workspace/templates`, async () => ({ templates: await listTemplates() }));
  router.post(`${API}/workspace/templates/:id`, async ({ user, params, json }) => {
    manager.requireNotOverQuota(user);
    const b = await json();
    const ids = manager.ids(user);
    const out = await applyTemplate(cfg, user.id, params.id, { name: b.name, ...ids });
    audit.write(user.id, "workspace.template", params.id, out);
    if (b.git === true || (b.git !== false && out.git)) out.gitInit = await gitInit(user, out.path);
    return reply(201, out);
  });
  // `git init` + first commit inside the learner's sandbox, so a project can be a repository from its first minute.
  async function gitInit(user, rel) {
    const ctx = await manager.prepare(user);
    try {
      const script =
        'git rev-parse --git-dir >/dev/null 2>&1 && { echo "already a repository"; exit 0; }; git init -q -b main && git add -A && git commit -q -m "Initial commit" --allow-empty && echo "repository created"';
      const r = await runSandboxed(manager, ctx, ["/bin/sh", "-c", script], {
        timeoutMs: 30000,
        cwd: `${ctx.home}/${rel}`,
      }).done;
      return { ok: r.code === 0, message: r.output.trim().split("\n").pop() };
    } finally {
      proxy?.revoke(ctx.secret);
    }
  }
  router.post(`${API}/workspace/git-init`, async ({ user, json }) => {
    const b = await json();
    const rel = String(b.path || "").replace(/^\/+/, "");
    if (!/^projects\/[A-Za-z0-9._-]{1,60}$/.test(rel)) throw bad("Give a folder inside projects/");
    return gitInit(user, rel);
  });
  router.post(`${API}/workspace/reset`, async ({ user, json }) => {
    const b = await json();
    if (b.confirm !== "RESET") throw bad('Send {"confirm":"RESET"} to confirm');
    if (manager.userSessions(user.id).length) throw bad("Close your terminals first");
    const out = await resetWorkspace(cfg, user.id, { keepProjects: b.keepProjects !== false });
    manager.usage.delete(user.id);
    audit.write(user.id, "workspace.reset", user.id, out);
    return out;
  });
  router.get(`${API}/workspace/usage`, async ({ user }) => manager.quotaOf(user));

  // ---- packages & runtimes ----
  router.get(`${API}/runtimes`, async ({ user }) => {
    const ctx = await manager.prepare(user);
    try {
      const ver = async (argv) => {
        const r = await runSandboxed(manager, ctx, argv, { timeoutMs: 8000 }).done;
        return r.code === 0 ? r.output.trim().split("\n")[0] : null;
      };
      const [node, npm, python, git] = await Promise.all([
        ver(["node", "-v"]),
        ver(["npm", "-v"]),
        ver([cfg.python, "--version"]),
        ver(["git", "--version"]),
      ]);
      const meta = ctx.meta;
      return {
        node,
        npm,
        python,
        git,
        venv: !!meta.venv,
        sandbox: describeProfile(cfg),
        presets: PRESETS.length,
      };
    } finally {
      proxy?.revoke(ctx.secret);
    }
  });
  router.get(`${API}/packages/environments`, () => ({ environments: PRESETS }));
  router.get(`${API}/packages/pip`, async ({ user, query }) => {
    rl(user);
    return packages.installedPip(user, { fresh: query.fresh === "1" });
  });
  router.get(`${API}/packages/npm`, async ({ user, query }) => {
    rl(user);
    return {
      projects: packages.npmProjects(user),
      ...(await packages.installedNpm(user, query.cwd || "", query.global === "1")),
    };
  });
  router.get(`${API}/packages/check`, async ({ user, query }) => {
    rl(user);
    return packages.check(query.manager, query.name || "");
  });
  router.get(`${API}/packages/search`, async ({ user, query }) => {
    rl(user);
    return { results: await packages.searchNpm(query.q || "") };
  });
  router.get(`${API}/packages/jobs`, ({ user }) => ({ jobs: packages.list(user) }));
  router.post(`${API}/packages/jobs`, async ({ user, json }) => {
    rl(user);
    return reply(202, await packages.start(user, await json()));
  });
  router.get(`${API}/packages/jobs/:id`, ({ user, params }) =>
    packages.view(packages.get(user, params.id), { log: true }),
  );
  router.delete(`${API}/packages/jobs/:id`, ({ user, params }) => packages.cancel(user, params.id));
  router.get(`${API}/packages/jobs/:id/stream`, ({ user, params, res }) => {
    const j = packages.get(user, params.id);
    const s = sse(res);
    s.write("log", { data: j.log });
    if (j.state !== "running") {
      s.write("end", { state: j.state, code: j.code });
      s.end();
      return;
    }
    const on = (m) => {
      if (m.type === "data") s.write("log", { data: m.data });
      else {
        s.write("end", m);
        s.end();
      }
    };
    packages.on(j.id, on);
    res.on("close", () => packages.off(j.id, on));
  });

  // ---- staff / admin ----
  router.get(
    `${API}/admin/sessions`,
    ({ user }) => ({ sessions: manager.list(user, { all: true }) }),
    staff,
  );
  router.post(
    `${API}/admin/sessions/:id/kill`,
    async ({ user, params }) => {
      await manager.destroy(params.id, user, `closed by ${user.role} ${user.id}`);
      return { closed: true };
    },
    admin,
  );
  router.get(
    `${API}/admin/audit`,
    ({ query }) => ({
      entries: audit.tail(Math.min(500, Number(query.limit) || 100), {
        actor: query.actor,
        action: query.action,
      }),
      verify: audit.verify(),
    }),
    admin,
  );
  router.get(
    `${API}/admin/egress`,
    () => (proxy ? proxy.stats() : { mode: cfg.egressMode }),
    admin,
  );
  router.get(
    `${API}/admin/overview`,
    async () => ({
      health: manager.health(),
      sandbox: describeProfile(cfg),
      sessions: manager.list({ id: "_", role: "admin" }, { all: true }),
      jobs: [...packages.jobs.values()].map((j) => packages.view(j)),
      egress: proxy ? proxy.stats() : null,
    }),
    admin,
  );

  // ---- WebSocket: /ws/terminal/<id>?token=…&mode=rw|watch|assist ----
  const joinedPerSession = new Map();
  const wsBucket = (id) => {
    if (!joinedPerSession.has(id)) joinedPerSession.set(id, new Bucket(20, 2));
    return joinedPerSession.get(id);
  };
  const onUpgrade = (req, socket) => {
    try {
      const url = new URL(req.url, "http://x");
      const m = /^\/ws\/terminal\/([\w-]{3,40})$/.exec(url.pathname);
      if (!m) {
        refuse(socket, 404, "Not Found");
        return;
      }
      let user;
      try {
        user = verifyToken(cfg.secret, bearerFrom(req, url));
      } catch {
        refuse(socket, 401, "Unauthorized");
        return;
      }
      let session;
      try {
        session = manager.access(user, m[1]);
      } catch {
        refuse(socket, 404, "Not Found");
        return;
      }
      const owner = session.owner.id === user.id;
      let mode = url.searchParams.get("mode") || (owner ? "rw" : "watch");
      if (!["rw", "watch", "assist"].includes(mode)) mode = owner ? "rw" : "watch";
      if (!owner && mode === "rw") mode = "watch";
      if (owner && mode === "assist") mode = "rw";
      if (!wsBucket(session.id).take(user.id).ok) {
        refuse(socket, 429, "Too Many Requests");
        return;
      }
      const ws = acceptUpgrade(req, socket);
      if (!ws) return;
      if (!owner)
        audit.write(user.id, `session.${mode === "assist" ? "assist" : "watch"}`, session.id, {
          owner: session.owner.id,
        });
      const peer = session.attach(ws, user, {
        mode,
        since: Number(url.searchParams.get("since")) || 0,
      });
      ws.on("message", (data, binary) => {
        if (binary) return;
        let msg;
        try {
          msg = JSON.parse(data);
        } catch {
          ws.sendJson({ t: "error", msg: "Messages must be JSON" });
          return;
        }
        switch (msg.t) {
          case "in":
            if (typeof msg.d !== "string" || msg.d.length > 1 << 20) return;
            if (!session.canWrite(peer)) {
              if (peer.mode !== "watch")
                ws.sendJson({
                  t: "warn",
                  msg: "The owner has not allowed typing in this terminal.",
                });
              return;
            }
            if (!session.write(msg.d, peer))
              ws.sendJson({
                t: "warn",
                msg: "Input was too fast and part of it was dropped. Paste in smaller pieces.",
              });
            break;
          case "resize":
            if (owner) session.resize(msg.cols, msg.rows);
            break;
          case "signal":
            if (session.canWrite(peer)) session.signal(String(msg.sig));
            break;
          case "assist":
            if (owner) session.setAssist(!!msg.on, user.id);
            break;
          case "ping":
            ws.sendJson({ t: "pong", at: msg.at || null });
            break;
          default:
            break;
        }
      });
      ws.on("close", () => session.detach(peer));
    } catch (e) {
      log.error("ws upgrade failed", { err: String(e) });
      try {
        socket.destroy();
      } catch {
        /* gone */
      }
    }
  };

  const svc = createService({
    name: "terminal",
    router,
    authenticate,
    log,
    onUpgrade,
    maxBody: 2_000_000,
  });
  const { server } = svc;
  // The shell's `vtl` command calls this service back; keep the advertised port right even when started with port 0.
  server.on("listening", () => {
    const a = server.address();
    if (a && typeof a === "object") cfg.port = a.port;
  });
  manager.start();
  const origClose = server.close.bind(server);
  server.close = (cb) => {
    manager.shutdown().finally(async () => {
      await preview?.close();
      await proxy?.close();
      origClose(cb);
      server.closeAllConnections?.();
    });
    return server;
  };
  // Orderly stop: end every shell, close the egress proxy, then the HTTP server (open sockets are dropped).
  const close = async () => {
    await manager.shutdown();
    await preview?.close?.();
    await proxy?.close?.();
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  };
  return { server, cfg, manager, audit, proxy, preview, files, packages, router, close };
}

export { send, forbidden, notFound };
