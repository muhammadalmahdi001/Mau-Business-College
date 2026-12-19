// NETLAB microservice: HTTP API under /api/v1/netlab, the realtime socket at /ws/netlab and the lab console at /netlab/ui.
// Learners build topologies, configure devices through a real CLI, send packets, capture and analyse traffic, run guided
// troubleshooting scenarios that are marked automatically, and use design-review tools. Trainers see every learner's work.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Router,
  createService,
  bad,
  forbidden,
  notFound,
  reply,
  tooMany,
  HttpError,
} from "../_common/http.mjs";
import { makeAuthenticator, verifyToken, bearerFrom } from "../_common/auth.mjs";
import { acceptUpgrade, refuse } from "../_common/ws.mjs";
import { createLogger } from "../_common/log.mjs";
import { Bucket } from "../_common/ratelimit.mjs";
import { LabStore, AuditLog } from "../_common/store.mjs";
import { Hub } from "../_common/hub.mjs";
import { loadConfig } from "./config.mjs";
import { ProjectService } from "./projects.mjs";
import {
  DEVICE_KINDS,
  validateTopology,
  getDevice,
  getIface,
  ifaceStatus,
  isHost,
  isSwitch,
} from "./topology.mjs";
import { listTemplates, TEMPLATE_CATALOGUE } from "./templates.mjs";
import {
  SCENARIOS,
  getScenario,
  publicScenario,
  listScenarios,
  validateScenarios,
} from "./scenarios.mjs";
import { listFaults } from "./faults.mjs";
import { CHECK_TYPES } from "./checks.mjs";
import { makeShell, applyConfigText, HostShell } from "./cli.mjs";
import { renderConfig, configHash } from "./runcfg.mjs";
import {
  ping,
  traceroute,
  tcpConnect,
  dnsQuery,
  dhcpAcquire,
  arpAnnounce,
  macFlood,
  renderPing,
  renderTraceroute,
} from "./ops.mjs";
import {
  ipamAudit,
  vlsmPlan,
  reachabilityMatrix,
  redundancyAnalysis,
  failureImpact,
  lintTopology,
  configDiff,
  pushPreview,
  healthReport,
} from "./analysis.mjs";
import { routeToJson, ribToJson, ospfRouterId } from "./routing.mjs";
import { natRows, dhcpRows, dhcpPoolStats } from "./services.mjs";
import { analyseAcl, parseRule, makeAcl, evaluateAcl, ruleText } from "./acl.mjs";
import { decodeFrame, describeFrame, protocolOf } from "./packet.mjs";
import {
  parseCidrStr,
  cidrText,
  n2ip,
  ip2n,
  hostCount,
  firstHost,
  lastHost,
  wildcardOf,
  lenToMask,
  classify,
  aggregate,
  supernet,
  isIp,
  parseIp,
  PROTO_NUM,
  need,
  ciscoMac,
  nerr,
} from "./addr.mjs";
import { applyFault } from "./faults.mjs";
import { Network } from "./sim.mjs";
import { gradebookCsv } from "./exams.mjs";
import {
  generate as genPractice,
  publicQuestions,
  mark as markPractice,
  newSeed,
  TYPES as PRACTICE_TYPES,
} from "./practice.mjs";
import { verifyDefinition, validateDefinition, slug, toScenario } from "./authoring.mjs";
import {
  buildPack,
  evaluate as evaluateCompliance,
  remediationPlan,
  BASELINE,
} from "./compliance.mjs";

const API = "/api/v1/netlab";
const VERSION = "1.0.0";
const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};

export async function createNetlabApp(overrides = {}, env = process.env) {
  const cfg = loadConfig(env, overrides);
  const log = overrides.log || createLogger("netlab");
  validateScenarios();
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const store = new LabStore(cfg.dataDir);
  const audit = new AuditLog(path.join(cfg.dataDir, "audit.jsonl"));
  const isStaff = (u) => u.role === "trainer" || u.role === "admin";

  const hub = new Hub({
    replay: cfg.hubReplay,
    maxBuffered: cfg.wsMaxBuffered,
    maxSubsPerSocket: cfg.wsMaxSubsPerSocket,
    authorize: (user, topic) => {
      const i = topic.indexOf(":");
      const kind = topic.slice(0, i);
      const rest = topic.slice(i + 1);
      if (isStaff(user)) return true;
      if (kind === "project") return rest.startsWith(`${user.id}.`);
      if (kind === "user") return rest === user.id;
      return false;
    },
  });
  // Trainer-authored scenarios live in one shared collection and join the built-in catalogue through this instance's provider.
  const SHARED = "_shared";
  const authored = () => store.coll(SHARED, "scenarios");
  const provider = {
    list: () => authored().list().map(toScenario),
    get: (id) => (authored().has(id) ? toScenario(authored().get(id)) : null),
  };
  const projects = new ProjectService({ store, cfg, audit, hub, provider });
  const realUsers = () => store.users().filter((u) => u !== SHARED);

  const authenticate = makeAuthenticator({ secret: cfg.secret, serviceKey: cfg.serviceKey });
  const apiBucket = new Bucket(cfg.apiBurst, cfg.apiRatePerSec);
  const heavyBucket = new Bucket(cfg.heavyBurst, cfg.heavyRatePerSec);
  const router = new Router();
  const staff = { roles: ["trainer", "admin"] };
  const catalogue = [];
  const route = (method, p, handler, opts) => {
    catalogue.push({
      method: method.toUpperCase(),
      path: p,
      roles: opts?.roles || (opts?.public ? "public" : "any"),
    });
    router[method](`${API}${p}`, handler, opts);
  };
  const rl = (user) => {
    const r = apiBucket.take(user.id);
    if (!r.ok) throw tooMany("Slow down a little", r.retryAfterSec);
  };
  const heavy = (user) => {
    const r = heavyBucket.take(user.id);
    if (!r.ok) throw tooMany("That analysis is expensive: wait a few seconds", r.retryAfterSec);
  };
  const ownerOf = (user, query) => {
    if (query?.owner && query.owner !== user.id) {
      if (!isStaff(user)) throw forbidden("Only staff can view another learner's work");
      return query.owner;
    }
    return user.id;
  };
  const obj = (b, what = "body") => {
    if (!b || typeof b !== "object" || Array.isArray(b))
      throw bad(`The ${what} must be a JSON object`);
    return b;
  };
  const writableBy = (user, ownerId) => {
    if (ownerId !== user.id && !isStaff(user))
      throw forbidden("You can only change your own projects");
  };

  // ------------------------------------------------------------------ public: UI and health
  const serveUi = ({ params, res }) => {
    const name = params?.file || "index.html";
    if (!/^[A-Za-z0-9._-]+$/.test(name)) throw notFound();
    const file = path.join(UI_DIR, name);
    if (!file.startsWith(UI_DIR) || !fs.existsSync(file)) throw notFound();
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(fs.readFileSync(file));
  };
  router.get("/netlab/ui", serveUi, { public: true });
  router.get("/netlab/ui/:file", serveUi, { public: true });
  route(
    "get",
    "/health",
    () => ({
      ok: true,
      service: "vtl-netlab",
      version: VERSION,
      hub: hub.stats(),
      scenarios: SCENARIOS.length,
      templates: Object.keys(TEMPLATE_CATALOGUE).length,
      uptimeSec: Math.round(process.uptime()),
    }),
    { public: true },
  );

  // ------------------------------------------------------------------ catalogue
  route("get", "/catalogue", ({ user }) => {
    rl(user);
    return {
      deviceKinds: DEVICE_KINDS,
      templates: listTemplates(),
      scenarios: listScenarios(provider),
      faults: listFaults(),
      checkTypes: CHECK_TYPES,
      endpoints: catalogue.length,
    };
  });
  route("get", "/templates", ({ user }) => {
    rl(user);
    return { templates: listTemplates() };
  });
  route("get", "/scenarios", ({ user }) => {
    rl(user);
    return { scenarios: listScenarios(provider) };
  });
  route("get", "/scenarios/:id", ({ user, params }) => {
    rl(user);
    return publicScenario(getScenario(params.id, provider), { includeSolution: isStaff(user) });
  });
  route("post", "/scenarios/:id/start", async ({ user, params, json }) => {
    rl(user);
    const b = await json().catch(() => ({}));
    const s = getScenario(params.id, provider);
    return reply(
      201,
      projects.create(user, { name: b?.name || s.title.slice(0, 70), scenario: s.id }),
    );
  });

  // ------------------------------------------------------------------ projects
  route("get", "/projects", ({ user, query }) => {
    rl(user);
    return { projects: projects.list(ownerOf(user, query)) };
  });
  route("post", "/projects", async ({ user, json }) => {
    rl(user);
    return reply(201, projects.create(user, obj(await json())));
  });
  route("get", "/projects/:id", ({ user, params, query }) => {
    rl(user);
    return projects.view(projects.load(ownerOf(user, query), params.id));
  });
  route("patch", "/projects/:id", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    if (b.notes !== undefined) {
      const p = projects.load(owner, params.id);
      p.notes = String(b.notes).slice(0, 4000);
      projects.persist(owner, p);
    }
    return b.name
      ? projects.rename(user, owner, params.id, b.name)
      : projects.view(projects.load(owner, params.id));
  });
  route("delete", "/projects/:id", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.remove(user, owner, params.id);
  });
  route("post", "/projects/:id/clone", async ({ user, params, query, json }) => {
    rl(user);
    const b = await json().catch(() => ({}));
    return reply(201, projects.clone(user, ownerOf(user, query), params.id, b?.name));
  });
  route("get", "/projects/:id/export", ({ user, params, query }) => {
    rl(user);
    return projects.exportProject(ownerOf(user, query), params.id);
  });
  route("post", "/projects/:id/reset", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.resetRuntime(user, owner, params.id);
  });
  route("get", "/projects/:id/validate", ({ user, params, query }) => {
    rl(user);
    return validateTopology(projects.load(ownerOf(user, query), params.id).topology);
  });

  // ------------------------------------------------------------------ topology editing
  const edit = (method, p, fn) =>
    route(method, p, async (ctx) => {
      rl(ctx.user);
      const owner = ownerOf(ctx.user, ctx.query);
      writableBy(ctx.user, owner);
      const b = ["post", "patch", "put"].includes(method) ? obj(await ctx.json()) : {};
      return fn(ctx, owner, b);
    });
  edit("post", "/projects/:id/devices", ({ user, params }, owner, b) =>
    reply(
      201,
      projects.addDevice(user, owner, params.id, { kind: b.kind, name: b.name, x: b.x, y: b.y }),
    ),
  );
  edit("patch", "/projects/:id/devices/:dev", ({ user, params }, owner, b) => {
    if (b.name && b.name !== params.dev)
      projects.renameDevice(user, owner, params.id, params.dev, b.name);
    const dev = b.name || params.dev;
    if (b.x !== undefined && b.y !== undefined)
      projects.moveDevice(user, owner, params.id, dev, b.x, b.y);
    if (b.hostname) {
      const p = projects.load(owner, params.id);
      need(/^[\w-]{1,30}$/.test(b.hostname), "Invalid hostname");
      getDevice(p.topology, dev).hostname = b.hostname;
      projects.persist(owner, p);
    }
    return projects.view(projects.load(owner, params.id));
  });
  edit("delete", "/projects/:id/devices/:dev", ({ user, params }, owner) =>
    projects.removeDevice(user, owner, params.id, params.dev),
  );
  edit("post", "/projects/:id/links", ({ user, params }, owner, b) =>
    reply(201, projects.connect(user, owner, params.id, b)),
  );
  edit("patch", "/projects/:id/links/:lid", ({ user, params }, owner, b) =>
    projects.setLink(user, owner, params.id, params.lid, b),
  );
  edit("delete", "/projects/:id/links/:lid", ({ user, params }, owner) =>
    projects.disconnect(user, owner, params.id, params.lid),
  );

  // ------------------------------------------------------------------ device configuration
  const deviceView = (net, d) => {
    const st = {};
    for (const i of Object.values(d.interfaces)) st[i.name] = ifaceStatus(net.topo, d, i, net.idx);
    return {
      id: d.id,
      kind: d.kind,
      hostname: d.hostname,
      pos: d.pos,
      configHash: configHash(d),
      interfaces: d.interfaces,
      status: st,
      vlans: d.vlans,
      routes: d.routes,
      ospf: d.ospf,
      rip: d.rip,
      acls: Object.fromEntries(
        Object.entries(d.acls).map(([k, a]) => [
          k,
          { type: a.type, rules: a.rules.map((r) => ruleText(r, a.type)) },
        ]),
      ),
      nat: d.nat,
      dhcp: d.dhcp,
      dnsServer: d.dnsServer,
      host: d.host,
      services: d.services,
      stp: d.stp,
      security: d.security,
      ipRouting: d.ipRouting,
    };
  };
  // Read-only view: a Network over a private copy of the project, so a GET can never change it.
  const projectNet = (p, fn) => {
    const copy = JSON.parse(JSON.stringify({ t: p.topology, r: p.runtime }));
    return fn(new Network(copy.t, copy.r, { traceLimit: 50 }));
  };
  route("get", "/projects/:id/devices/:dev", ({ user, params, query }) => {
    rl(user);
    const p = projects.load(ownerOf(user, query), params.id);
    return projectNet(p, (n) => deviceView(n, getDevice(n.topo, params.dev)));
  });

  route("get", "/projects/:id/devices/:dev/running-config", ({ user, params, query }) => {
    rl(user);
    const p = projects.load(ownerOf(user, query), params.id);
    const d = getDevice(p.topology, params.dev);
    return {
      device: d.id,
      text: renderConfig(d),
      hash: configHash(d),
      startup: d.startup ?? null,
      unsaved: d.startup ? d.startup !== renderConfig(d) : true,
    };
  });

  route("post", "/projects/:id/devices/:dev/config", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    need(
      typeof b.text === "string" && b.text.length <= 60000,
      "text must be a string of at most 60000 characters",
    );
    if (b.preview) {
      const p = projects.load(owner, params.id);
      return pushPreview(getDevice(p.topology, params.dev), b.text, {
        removeExtra: !!b.removeExtra,
      });
    }
    const { out, project } = await projects.run(
      user,
      owner,
      params.id,
      (net) => applyConfigText(net, params.dev, b.text),
      { topic: "config" },
    );
    if (out.errors.length)
      throw new HttpError(422, `${out.errors.length} configuration line(s) were rejected`, {
        errors: out.errors,
        applied: out.lines - out.errors.length,
      });
    const d = getDevice(project.topology, params.dev);
    return {
      applied: out.lines,
      hash: configHash(d),
      validation: validateTopology(project.topology),
    };
  });

  const IFACE_FIELDS = [
    "ip",
    "len",
    "mask",
    "shutdown",
    "description",
    "mode",
    "accessVlan",
    "nativeVlan",
    "trunkAllowed",
    "aclIn",
    "aclOut",
    "natRole",
    "ospfCost",
    "mtu",
    "portfast",
    "helper",
    "encap",
  ];
  route(
    "put",
    "/projects/:id/devices/:dev/interfaces/:ifc",
    async ({ user, params, query, json }) => {
      rl(user);
      const owner = ownerOf(user, query);
      writableBy(user, owner);
      const b = obj(await json());
      for (const k of Object.keys(b))
        need(IFACE_FIELDS.includes(k), `Unknown interface field "${k}"`, { allowed: IFACE_FIELDS });
      const lines = [`interface ${params.ifc}`];
      if (b.encap !== undefined)
        lines.push(
          b.encap === null ? " no encapsulation dot1q 1" : ` encapsulation dot1q ${b.encap}`,
        );
      if (b.ip !== undefined)
        lines.push(
          b.ip === null
            ? " no ip address"
            : ` ip address ${b.ip} ${b.mask || lenToMask(Number(b.len ?? 24))}`,
        );
      if (b.mode) lines.push(` switchport mode ${b.mode}`);
      if (b.accessVlan !== undefined) lines.push(` switchport access vlan ${b.accessVlan}`);
      if (b.nativeVlan !== undefined) lines.push(` switchport trunk native vlan ${b.nativeVlan}`);
      if (b.trunkAllowed !== undefined)
        lines.push(
          ` switchport trunk allowed vlan ${b.trunkAllowed === null ? "all" : b.trunkAllowed.length ? b.trunkAllowed.join(",") : "none"}`,
        );
      if (b.aclIn !== undefined)
        lines.push(b.aclIn ? ` ip access-group ${b.aclIn} in` : " no ip access-group x in");
      if (b.aclOut !== undefined)
        lines.push(b.aclOut ? ` ip access-group ${b.aclOut} out` : " no ip access-group x out");
      if (b.natRole !== undefined)
        lines.push(b.natRole ? ` ip nat ${b.natRole}` : " no ip nat inside");
      if (b.ospfCost !== undefined)
        lines.push(b.ospfCost === null ? " no ip ospf cost" : ` ip ospf cost ${b.ospfCost}`);
      if (b.mtu !== undefined) lines.push(` mtu ${b.mtu}`);
      if (b.portfast !== undefined)
        lines.push(b.portfast ? " spanning-tree portfast" : " no spanning-tree portfast");
      if (b.helper) lines.push(` ip helper-address ${b.helper}`);
      if (b.description !== undefined)
        lines.push(b.description ? ` description ${b.description}` : " no description");
      if (b.shutdown !== undefined) lines.push(b.shutdown ? " shutdown" : " no shutdown");
      const { out, project } = await projects.run(
        user,
        owner,
        params.id,
        (net) => applyConfigText(net, params.dev, lines.join("\n")),
        { topic: "config" },
      );
      if (out.errors.length)
        throw new HttpError(422, "The interface change was rejected", { errors: out.errors });
      return {
        interface: getIface(getDevice(project.topology, params.dev), params.ifc),
        validation: validateTopology(project.topology),
      };
    },
  );

  route("put", "/projects/:id/devices/:dev/host", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    const r = await projects.run(
      user,
      owner,
      params.id,
      (net, p) => {
        const d = getDevice(p.topology, params.dev);
        need(isHost(d), `${params.dev} is not a PC or server`);
        const nic = d.interfaces.Ethernet0;
        if (b.ip !== undefined) {
          if (b.ip === null) {
            nic.ip = null;
            nic.len = null;
          } else {
            nic.ip = parseIp(b.ip, "address");
            nic.len = Number(b.len ?? 24);
            need(nic.len >= 1 && nic.len <= 32, "len must be between 1 and 32");
          }
          d.host.dhcpClient = false;
        }
        if (b.gateway !== undefined)
          d.host.gateway = b.gateway === null ? null : parseIp(b.gateway, "gateway");
        if (b.dns !== undefined) {
          need(
            Array.isArray(b.dns) && b.dns.length <= 4,
            "dns must be a list of at most 4 addresses",
          );
          d.host.dns = b.dns.map((x) => parseIp(x, "DNS server"));
        }
        if (b.shutdown !== undefined) nic.shutdown = !!b.shutdown;
        if (b.services !== undefined) {
          need(
            Array.isArray(b.services) && b.services.length <= 20,
            "services must be a list of at most 20 entries",
          );
          d.services = b.services.map((s) => ({
            proto: s.proto === "udp" ? "udp" : "tcp",
            port: Number(s.port),
            name: String(s.name || s.port).slice(0, 20),
            enabled: s.enabled !== false,
            ...(s.body ? { body: String(s.body).slice(0, 2000) } : {}),
          }));
        }
        net.dirty = true;
        net.invalidate();
        return { host: d.host, ip: nic.ip === null ? null : n2ip(nic.ip), len: nic.len };
      },
      { topic: "config" },
    );
    return r.out;
  });

  // ------------------------------------------------------------------ tables and control plane
  route("get", "/projects/:id/devices/:dev/tables/:kind", ({ user, params, query }) => {
    rl(user);
    const p = projects.load(ownerOf(user, query), params.id);
    return projectNet(p, (net) => {
      const d = getDevice(p.topology, params.dev);
      const now = net.now;
      switch (params.kind) {
        case "routes":
          return { routes: ribToJson(net.rib(d.id)) };
        case "arp":
          return {
            arp: Object.entries(net.rt.arp[d.id] || {}).map(([ip, e]) => ({
              ip: n2ip(Number(ip)),
              mac: e.mac,
              interface: e.ifc,
              ageSec: Math.round((now - e.at) / 1000),
            })),
          };
        case "mac":
          return {
            mac: [
              ...d.macStatic.map((m) => ({
                vlan: m.vlan,
                mac: m.mac,
                port: m.ifc,
                type: "static",
              })),
              ...Object.entries(net.rt.mac[d.id] || {}).flatMap(([v, t]) =>
                Object.entries(t)
                  .filter(([, e]) => now - e.at <= 300000)
                  .map(([mac, e]) => ({
                    vlan: Number(v),
                    mac,
                    port: e.ifc,
                    type: "dynamic",
                    ageSec: Math.round((now - e.at) / 1000),
                  })),
              ),
            ],
          };
        case "stp":
          return { stp: net.stp.perSwitch[d.id] || {} };
        case "ospf":
          return {
            routerId: d.ospf ? n2ip(ospfRouterId(net.topo, d)) : null,
            neighbors: net.control.ospf.neighbors[d.id] || [],
            spf: net.control.ospf.spf[d.id] || null,
            problems: net.control.ospf.problems.filter((x) => x.devices.includes(d.id)),
          };
        case "rip":
          return {
            rounds: net.control.rip.rounds,
            neighbors: net.control.rip.neighbors[d.id] || [],
            table: [...(net.control.rip.tables?.get(d.id)?.table.values() || [])].map((e) => ({
              prefix: cidrText(e.net, e.len),
              metric: e.metric,
              via: e.hop === null ? null : n2ip(e.hop),
              interface: e.ifc,
            })),
          };
        case "nat":
          return { translations: natRows(net.rt, d.id, now) };
        case "dhcp":
          return { bindings: dhcpRows(d, net.rt, now), pools: dhcpPoolStats(d, net.rt, now) };
        case "counters":
          return { counters: net.rt.counters[d.id] || {} };
        case "acls":
          return {
            acls: Object.entries(d.acls).map(([name, a]) => ({
              name,
              type: a.type,
              rules: a.rules.map((r, k) => ({
                text: ruleText(r, a.type),
                hits: net.rt.aclHits[d.id]?.[name]?.[k] ?? 0,
              })),
            })),
            analysis: Object.fromEntries(
              Object.entries(d.acls)
                .filter(([, a]) => a.type === "extended")
                .map(([n, a]) => [n, analyseAcl(a)]),
            ),
          };
        case "sessions":
          return {
            sessions: (net.rt.sessions[d.id] || []).map((s) => ({
              proto: s.proto,
              src: n2ip(s.src),
              sport: s.sport ?? null,
              dst: n2ip(s.dst),
              dport: s.dport ?? null,
              idleSec: Math.round((now - s.last) / 1000),
            })),
          };
        default:
          throw notFound(`Unknown table "${params.kind}"`);
      }
    });
  });

  route("get", "/projects/:id/control", ({ user, params, query }) => {
    rl(user);
    const p = projects.load(ownerOf(user, query), params.id);
    return projectNet(p, (net) => ({
      routers: Object.fromEntries(
        [...net.control.ribs]
          .filter(([id]) => !isHost(p.topology.devices[id]))
          .map(([id, rib]) => [id, ribToJson(rib)]),
      ),
      ospf: {
        neighbors: net.control.ospf.neighbors,
        segments: net.control.ospf.segments,
        problems: net.control.ospf.problems,
        lsdb: net.control.ospf.lsdb,
      },
      rip: {
        rounds: net.control.rip.rounds,
        converged: net.control.rip.converged,
        neighbors: net.control.rip.neighbors,
      },
      diagnostics: net.control.diagnostics,
      stp: {
        vlans: Object.fromEntries(Object.entries(net.stp.vlans).map(([v, i]) => [v, i.domains])),
        perSwitch: net.stp.perSwitch,
      },
    }));
  });

  route("get", "/projects/:id/path", ({ user, params, query }) => {
    rl(user);
    need(query.from && query.to, "from and to are required");
    const p = projects.load(ownerOf(user, query), params.id);
    return projectNet(p, (net) => {
      const r = traceroute(net, query.from, query.to, { maxHops: 16, probes: 1 });
      return {
        path: [query.from, ...r.hops.map((h) => h.name || h.address || "*")],
        reached: r.reached,
        hops: r.hops,
      };
    });
  });

  // ------------------------------------------------------------------ operations
  const num = (v, name, lo, hi) => {
    if (v === undefined || v === null) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi)
      throw bad(`${name} must be a number between ${lo} and ${hi}`);
    return n;
  };
  const OPS = {
    ping: (net, b) => {
      const r = ping(net, b.from, b.to, {
        count: num(b.count, "count", 1, 100),
        size: num(b.size, "size", 0, 18000),
        ttl: num(b.ttl, "ttl", 1, 255),
        df: !!b.df,
        intervalMs: num(b.intervalMs, "intervalMs", 1, 10000),
        timeoutMs: num(b.timeoutMs, "timeoutMs", 10, 20000),
        source: b.source || null,
      });
      return { result: r, text: renderPing(net.dev(b.from), r) };
    },
    traceroute: (net, b) => {
      const r = traceroute(net, b.from, b.to, {
        maxHops: num(b.maxHops, "maxHops", 1, 40),
        probes: num(b.probes, "probes", 1, 5),
      });
      return { result: r, text: renderTraceroute(net.dev(b.from), r) };
    },
    tcp: (net, b) => ({
      result: tcpConnect(net, b.from, b.to, Number(b.port), {
        http: !!b.http,
        path: b.path || "/",
        timeoutMs: num(b.timeoutMs, "timeoutMs", 100, 20000),
      }),
    }),
    dns: (net, b) => ({
      result: dnsQuery(net, b.from, b.name, { type: b.type || "A", server: b.server }),
    }),
    dhcp: (net, b) => ({ result: dhcpAcquire(net, b.host, { release: !!b.release }) }),
    "arp-announce": (net, b) => ({ result: arpAnnounce(net, b.host, b.claim) }),
    "mac-flood": (net, b) => ({
      result: macFlood(net, b.host, num(b.count, "count", 1, 500) ?? 50),
    }),
  };
  route("post", "/projects/:id/ops/:kind", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    const op = OPS[params.kind];
    if (!op) throw notFound(`Unknown operation "${params.kind}"`, { operations: Object.keys(OPS) });
    const capture =
      b.capture === true
        ? ["*"]
        : Array.isArray(b.capture)
          ? b.capture.slice(0, 40).map(String)
          : [];
    const { out, net } = await projects.run(user, owner, params.id, (n) => op(n, b), {
      capture,
      seed: b.seed === undefined ? undefined : Number(b.seed),
      traceLimit: cfg.traceLimit,
      topic: `op:${params.kind}`,
      persist: b.dryRun !== true,
    });
    const cap = capture.length
      ? projects.saveCapture(
          user,
          owner,
          params.id,
          net,
          `${params.kind} ${b.from || b.host || ""} ${b.to || ""}`.trim(),
        )
      : null;
    const wantTrace = b.trace !== false;
    return {
      ...out,
      capture: cap,
      summary: net.summary(),
      ...(wantTrace
        ? {
            trace: net.trace.slice(0, cfg.traceReturned),
            traceTruncated: net.trace.length > cfg.traceReturned || net.traceDropped > 0,
          }
        : {}),
    };
  });

  // ------------------------------------------------------------------ CLI
  route("post", "/projects/:id/devices/:dev/cli", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    const lines = Array.isArray(b.lines) ? b.lines : [String(b.line ?? "")];
    need(
      lines.length >= 1 &&
        lines.length <= 200 &&
        lines.every((l) => typeof l === "string" && l.length <= 1000),
      'Send "line" or up to 200 "lines" of at most 1000 characters',
    );
    const { out } = await projects.run(
      user,
      owner,
      params.id,
      (net, p) => {
        const shell = makeShell(net, params.dev, projects.session(p, params.dev));
        const outputs = [];
        for (const l of lines) outputs.push({ input: l, ...shell.exec(l) });
        p.sessions[params.dev] = shell.st;
        return { outputs, prompt: shell.prompt(), mode: shell.st.mode };
      },
      { topic: "cli" },
    );
    return {
      ...out,
      output: out.outputs
        .map((o) => o.output)
        .filter(Boolean)
        .join("\n"),
    };
  });
  route("get", "/projects/:id/devices/:dev/cli/complete", ({ user, params, query }) => {
    rl(user);
    const p = projects.load(ownerOf(user, query), params.id);
    if (isHost(getDevice(p.topology, params.dev)))
      return {
        options: [
          "ifconfig",
          "ping",
          "traceroute",
          "nslookup",
          "curl",
          "dhclient",
          "arp",
          "route",
          "service",
          "netstat",
          "help",
        ].filter((c) => c.startsWith(String(query.line || ""))),
      };
    return projectNet(p, (net) => {
      const shell = makeShell(net, params.dev, projects.session(p, params.dev));
      return { options: shell.complete(String(query.line || "")), prompt: shell.prompt() };
    });
  });
  route("post", "/projects/:id/devices/:dev/cli/reset", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const p = projects.load(owner, params.id);
    delete p.sessions[params.dev];
    projects.persist(owner, p);
    return { reset: true };
  });

  // ------------------------------------------------------------------ captures
  route("get", "/projects/:id/captures", ({ user, params, query }) => {
    rl(user);
    return { captures: projects.listCaptures(ownerOf(user, query), params.id) };
  });
  route("get", "/projects/:id/captures/:cid/packets", ({ user, params, query }) => {
    rl(user);
    return projects.capturePackets(ownerOf(user, query), params.cid, {
      filter: query.filter || "",
      limit: Math.min(2000, Number(query.limit) || 500),
      offset: Number(query.offset) || 0,
    });
  });
  route("get", "/projects/:id/captures/:cid/analysis", ({ user, params, query }) => {
    rl(user);
    return projects.captureAnalysis(ownerOf(user, query), params.cid);
  });
  route("get", "/projects/:id/captures/:cid/pcap", ({ user, params, query }) => {
    rl(user);
    const c = projects.captureDoc(ownerOf(user, query), params.cid);
    return reply(200, Buffer.from(c.pcapB64, "base64"), {
      "Content-Type": "application/vnd.tcpdump.pcap",
      "Content-Disposition": `attachment; filename="${params.cid}.pcap"`,
    });
  });
  route("delete", "/projects/:id/captures/:cid", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.deleteCapture(user, owner, params.cid);
  });
  route("post", "/pcap/analyse", async ({ user, raw }) => {
    rl(user);
    heavy(user);
    const buf = await raw(cfg.maxPcapUploadMb * 1048576);
    return projects.analysePcapUpload(buf);
  });

  // ------------------------------------------------------------------ snapshots and diff
  route("get", "/projects/:id/snapshots", ({ user, params, query }) => {
    rl(user);
    return { snapshots: projects.listSnapshots(ownerOf(user, query), params.id) };
  });
  route("post", "/projects/:id/snapshots", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = await json().catch(() => ({}));
    return reply(201, projects.snapshot(user, owner, params.id, b?.label));
  });
  route("post", "/projects/:id/snapshots/:sid/restore", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.restore(user, owner, params.id, params.sid);
  });
  route("delete", "/projects/:id/snapshots/:sid", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.deleteSnapshot(user, owner, params.id, params.sid);
  });
  route("get", "/projects/:id/diff", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    const p = projects.load(owner, params.id);
    need(query.from, "from (a snapshot id) is required");
    const a = projects.snapshotTopology(owner, params.id, query.from);
    const b = query.to ? projects.snapshotTopology(owner, params.id, query.to) : p.topology;
    return configDiff(a, b);
  });

  // ------------------------------------------------------------------ analysis
  route("get", "/projects/:id/analysis/ipam", ({ user, params, query }) => {
    rl(user);
    return ipamAudit(projects.load(ownerOf(user, query), params.id).topology);
  });
  route("get", "/projects/:id/analysis/redundancy", ({ user, params, query }) => {
    rl(user);
    return redundancyAnalysis(projects.load(ownerOf(user, query), params.id).topology);
  });
  route("get", "/projects/:id/analysis/lint", ({ user, params, query }) => {
    rl(user);
    return lintTopology(projects.load(ownerOf(user, query), params.id).topology);
  });
  route("get", "/projects/:id/analysis/health", ({ user, params, query }) => {
    rl(user);
    heavy(user);
    const p = projects.load(ownerOf(user, query), params.id);
    return healthReport(p.topology, p.runtime);
  });
  route("post", "/projects/:id/analysis/reachability", async ({ user, params, query, json }) => {
    rl(user);
    heavy(user);
    const b = await json().catch(() => ({}));
    const p = projects.load(ownerOf(user, query), params.id);
    return reachabilityMatrix(p.topology, p.runtime, {
      devices: Array.isArray(b?.devices) ? b.devices : null,
    });
  });
  route("post", "/projects/:id/analysis/failure-impact", async ({ user, params, query, json }) => {
    rl(user);
    heavy(user);
    const b = obj(await json());
    const p = projects.load(ownerOf(user, query), params.id);
    return failureImpact(p.topology, p.runtime, { link: b.link, device: b.device });
  });
  route("post", "/projects/:id/analysis/traffic", async ({ user, params, query, json }) => {
    rl(user);
    heavy(user);
    const b = obj(await json());
    return projects.traffic(ownerOf(user, query), params.id, b.flows);
  });
  route("get", "/projects/:id/logs", ({ user, params, query }) => {
    rl(user);
    const sev = query.severity === undefined ? 7 : Number(query.severity);
    if (!Number.isInteger(sev) || sev < 0 || sev > 7) throw bad("severity must be 0-7");
    return projects.logs(ownerOf(user, query), params.id, {
      device: query.device || null,
      maxSeverity: sev,
    });
  });
  route("post", "/projects/:id/analysis/compliance", async ({ user, params, query, json }) => {
    rl(user);
    heavy(user);
    const b = (await json().catch(() => ({}))) || {};
    const rules = buildPack(Array.isArray(b.rules) ? b.rules : [], {
      baseline: b.baseline !== false,
      only: Array.isArray(b.only) ? b.only : null,
    });
    return evaluateCompliance(projects.load(ownerOf(user, query), params.id).topology, rules);
  });
  route("post", "/projects/:id/compliance/remediate", async ({ user, params, query, json }) => {
    rl(user);
    heavy(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = (await json().catch(() => ({}))) || {};
    const rules = buildPack(Array.isArray(b.rules) ? b.rules : [], {
      baseline: b.baseline !== false,
      only: Array.isArray(b.only) ? b.only : null,
    });
    const p = projects.load(owner, params.id);
    const plan = remediationPlan(p.topology, rules, {
      devices: Array.isArray(b.devices) ? b.devices : null,
    });
    if (b.dryRun !== false) return { dryRun: true, ...plan };
    const { out } = await projects.run(
      user,
      owner,
      params.id,
      (net) =>
        plan.plan.map((s) => ({ device: s.device, ...applyConfigText(net, s.device, s.config) })),
      { topic: "config" },
    );
    const after = evaluateCompliance(projects.load(owner, params.id).topology, rules);
    audit.write(user.id, "compliance.remediate", params.id, {
      devices: plan.plan.map((s) => s.device),
      scoreBefore: plan.before,
      scoreAfter: after.score,
    });
    return {
      dryRun: false,
      applied: out.map((o) => ({ device: o.device, lines: o.lines, errors: o.errors })),
      scoreBefore: plan.before,
      scoreAfter: after.score,
      skipped: plan.skipped,
      remaining: after.bySeverity,
    };
  });
  route("get", "/compliance/baseline", ({ user }) => {
    rl(user);
    return {
      rules: BASELINE.map((r) => ({
        id: r.id,
        title: r.title,
        severity: r.severity,
        autoFix: !!r.fix,
      })),
    };
  });

  // ------------------------------------------------------------------ scenario authoring (trainers)
  const storedView = (s) => ({
    id: s.id,
    title: s.def.title,
    level: s.def.level,
    author: s.author,
    createdAt: s.createdAt,
    objectives: s.def.objectives.length,
  });
  route(
    "get",
    "/authoring/scenarios",
    ({ user, query }) => {
      rl(user);
      const all = authored()
        .list()
        .filter((s) => query.all === "1" || s.author === user.id || user.role === "admin");
      return { scenarios: all.map(storedView) };
    },
    staff,
  );
  route(
    "get",
    "/authoring/scenarios/:id",
    ({ user, params }) => {
      rl(user);
      if (!authored().has(params.id)) throw notFound("Scenario not found");
      return authored().get(params.id);
    },
    staff,
  );
  route(
    "post",
    "/authoring/verify",
    async ({ user, json }) => {
      rl(user);
      heavy(user);
      const b = obj(await json());
      return verifyDefinition(b.def ?? b);
    },
    staff,
  );
  route(
    "post",
    "/authoring/scenarios",
    async ({ user, json }) => {
      rl(user);
      heavy(user);
      const b = obj(await json());
      const def = b.def ?? b;
      validateDefinition(def);
      need(
        authored()
          .list()
          .filter((s) => s.author === user.id).length < 60,
        "You can keep at most 60 custom scenarios: delete some first",
      );
      const verification = verifyDefinition(def);
      const id = slug(def.title);
      authored().put(id, {
        id,
        author: user.id,
        createdAt: Date.now(),
        def: JSON.parse(JSON.stringify(def)),
      });
      audit.write(user.id, "authoring.publish", id, { title: def.title });
      return reply(201, { id, verification });
    },
    staff,
  );
  route(
    "delete",
    "/authoring/scenarios/:id",
    ({ user, params }) => {
      rl(user);
      if (!authored().has(params.id)) throw notFound("Scenario not found");
      const s = authored().get(params.id);
      if (s.author !== user.id && user.role !== "admin")
        throw forbidden("Only the author or an administrator can delete a scenario");
      authored().del(params.id);
      audit.write(user.id, "authoring.delete", params.id, {});
      return { deleted: params.id };
    },
    staff,
  );
  route("get", "/projects/:id/export/:what", ({ user, params, query }) => {
    rl(user);
    const d = projects.exportDoc(ownerOf(user, query), params.id, params.what);
    return reply(200, Buffer.from(d.body, "utf8"), {
      "Content-Type": d.type,
      "Content-Disposition": `attachment; filename="${d.filename}"`,
    });
  });

  // ------------------------------------------------------------------ exams
  route(
    "post",
    "/authoring/exams",
    async ({ user, json }) => reply(201, (rl(user), projects.createExam(user, obj(await json())))),
    staff,
  );
  route("get", "/exams", ({ user }) => {
    rl(user);
    return { exams: projects.listExams(user) };
  });
  route("get", "/exams/:id", ({ user, params }) => {
    rl(user);
    const e = projects.getExam(user, params.id);
    return {
      id: e.id,
      title: e.title,
      instructions: e.instructions,
      minutes: e.minutes,
      passMarkPct: e.passMarkPct,
      scenarios: e.scenarios.map((s) => publicScenario(getScenario(s, provider)).title),
    };
  });
  route("post", "/exams/:id/start", ({ user, params }) => {
    rl(user);
    return reply(201, projects.startExam(user, params.id));
  });
  route("get", "/exams/:id/attempt", ({ user, params }) => {
    rl(user);
    return projects.attempt(user, params.id);
  });
  route("post", "/exams/:id/submit", ({ user, params }) => {
    rl(user);
    heavy(user);
    return projects.submitExam(user, params.id);
  });
  route(
    "get",
    "/exams/:id/results",
    ({ user, params, query }) => {
      rl(user);
      const g = projects.gradebook(user, params.id);
      if (query.format === "csv")
        return reply(200, Buffer.from(gradebookCsv(g.exam, g.rows), "utf8"), {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${params.id}-results.csv"`,
        });
      return g;
    },
    staff,
  );
  route(
    "delete",
    "/exams/:id/attempts/:learner",
    ({ user, params }) => {
      rl(user);
      return projects.resetAttempt(user, params.learner, params.id);
    },
    staff,
  );
  // ------------------------------------------------------------------ subnetting practice (stateless generation, recorded results)
  route("post", "/practice/new", async ({ user, json }) => {
    rl(user);
    const b = (await json().catch(() => ({}))) || {};
    const params = {
      type: b.type || "mixed",
      count: b.count ?? 5,
      level: b.level || "medium",
      seed: b.seed ?? newSeed(),
    };
    return { ...params, types: PRACTICE_TYPES, questions: publicQuestions(genPractice(params)) };
  });
  route("post", "/practice/check", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    const params = {
      type: b.type || "mixed",
      count: b.count ?? 5,
      level: b.level || "medium",
      seed: b.seed,
    };
    const r = markPractice(params, b.answers);
    const c = store.coll(user.id, "practice");
    const cur = c.has("stats")
      ? c.get("stats")
      : { sessions: 0, score: 0, max: 0, byType: {}, recent: [] };
    cur.sessions++;
    cur.score += r.score;
    cur.max += r.max;
    for (const q of r.results) {
      const t = (cur.byType[q.type] ||= { right: 0, total: 0 });
      t.total++;
      if (q.allCorrect) t.right++;
    }
    cur.recent = [...cur.recent, { at: Date.now(), type: params.type, percent: r.percent }].slice(
      -30,
    );
    c.put("stats", cur);
    return r;
  });
  route("get", "/practice/stats", ({ user, query }) => {
    rl(user);
    const c = store.coll(ownerOf(user, query), "practice");
    return c.has("stats")
      ? c.get("stats")
      : { sessions: 0, score: 0, max: 0, byType: {}, recent: [] };
  });
  route("post", "/vlsm", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    return vlsmPlan(b.base, b.requirements);
  });

  // ------------------------------------------------------------------ faults, grading, hints
  route("post", "/projects/:id/faults", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = obj(await json());
    const info = projects.injectFault(user, owner, params.id, b);
    return reply(
      201,
      user.role === "student"
        ? { title: info.title, symptom: info.symptom, hints: info.hints.slice(0, 1) }
        : info,
    );
  });
  route("post", "/projects/:id/faults/random", async ({ user, params, query, json }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    const b = await json().catch(() => ({}));
    return reply(201, projects.randomFault(user, owner, params.id, b?.seed));
  });
  route("post", "/projects/:id/grade", ({ user, params, query }) => {
    rl(user);
    heavy(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.grade(user, owner, params.id);
  });
  route("post", "/projects/:id/hint", ({ user, params, query }) => {
    rl(user);
    const owner = ownerOf(user, query);
    writableBy(user, owner);
    return projects.hint(user, owner, params.id);
  });
  route(
    "get",
    "/projects/:id/solution",
    ({ user, params, query }) => {
      rl(user);
      return projects.reveal(user, ownerOf(user, query), params.id);
    },
    staff,
  );
  route(
    "post",
    "/projects/:id/solve",
    ({ user, params, query }) => {
      rl(user);
      heavy(user);
      return projects.solve(user, ownerOf(user, query), params.id);
    },
    staff,
  );
  route("get", "/progress", ({ user, query }) => {
    rl(user);
    return projects.progress(ownerOf(user, query));
  });

  // ------------------------------------------------------------------ stateless tools
  route("post", "/tools/subnet", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    const c = parseCidrStr(b.cidr);
    return {
      network: n2ip(c.net),
      prefix: cidrText(c.net, c.len),
      mask: lenToMask(c.len),
      wildcard: n2ip(wildcardOf(c.len)),
      broadcast: n2ip(c.bcast),
      firstHost: n2ip(firstHost(c.net, c.len)),
      lastHost: n2ip(lastHost(c.net, c.len)),
      usableHosts: hostCount(c.len),
      class: classify(c.net),
      binaryMask: lenToMask(c.len)
        .split(".")
        .map((o) => Number(o).toString(2).padStart(8, "0"))
        .join("."),
    };
  });
  route("post", "/tools/aggregate", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    need(
      Array.isArray(b.prefixes) && b.prefixes.length >= 1 && b.prefixes.length <= 500,
      "prefixes must be a list of 1-500 CIDR strings",
    );
    const list = b.prefixes.map((x) => {
      const c = parseCidrStr(x);
      return { net: c.net, len: c.len };
    });
    return {
      aggregated: aggregate(list).map((c) => cidrText(c.net, c.len)),
      singleSupernet: supernet(list),
    };
  });
  route("post", "/tools/acl-test", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    need(
      typeof b.rules === "string" && b.rules.length < 20000,
      "rules must be ACL text, one rule per line",
    );
    const type = b.type === "standard" ? "standard" : "extended";
    const acl = makeAcl(type);
    for (const line of b.rules
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean))
      acl.rules.push(parseRule(line, type));
    const results = (b.packets || []).slice(0, 100).map((pk) => {
      const proto = PROTO_NUM[pk.proto || "tcp"];
      need(proto !== undefined, `Unknown protocol ${pk.proto}`);
      const r = evaluateAcl(acl, {
        src: parseIp(pk.src, "source"),
        dst: parseIp(pk.dst, "destination"),
        proto,
        sport: pk.sport,
        dport: pk.dport,
        tcpFlags: pk.established ? { ack: true } : { syn: true },
        icmpType: pk.icmpType,
      });
      return { packet: pk, action: r.action, matched: r.rule, implicit: r.implicit };
    });
    return {
      rules: acl.rules.map((r) => ruleText(r, type)),
      results,
      analysis: type === "extended" ? analyseAcl(acl) : null,
    };
  });
  route("post", "/tools/frame-decode", async ({ user, json }) => {
    rl(user);
    const b = obj(await json());
    need(
      typeof b.hex === "string" && /^[0-9a-fA-F\s]+$/.test(b.hex) && b.hex.length <= 20000,
      "hex must be a hexadecimal string",
    );
    const f = decodeFrame(Buffer.from(b.hex.replace(/\s+/g, ""), "hex"));
    return {
      frame: f,
      summary: describeFrame(f),
      protocol: protocolOf(f),
      ciscoSrc: ciscoMac(f.src),
      ciscoDst: ciscoMac(f.dst),
    };
  });

  // ------------------------------------------------------------------ trainer / admin
  route(
    "get",
    "/admin/overview",
    ({ user }) => {
      rl(user);
      const users = realUsers();
      let projectsTotal = 0;
      let attempts = 0;
      for (const u of users) {
        projectsTotal += store.coll(u, "projects").ids().length;
        attempts += store
          .coll(u, "attempts")
          .list()
          .reduce((s, a) => s + a.history.length, 0);
      }
      return {
        users: users.length,
        projects: projectsTotal,
        scenarioAttempts: attempts,
        hub: hub.stats(),
      };
    },
    staff,
  );
  route(
    "get",
    "/admin/learners",
    ({ user }) => {
      rl(user);
      return {
        learners: realUsers().map((u) => {
          const pr = projects.progress(u);
          return {
            id: u,
            projects: store.coll(u, "projects").ids().length,
            completed: pr.completed,
            total: pr.total,
            storageMb: Math.round(store.usage(u) / 10485.76) / 100,
          };
        }),
      };
    },
    staff,
  );
  route(
    "get",
    "/admin/scenarios/:id/stats",
    ({ user, params }) => {
      rl(user);
      getScenario(params.id, provider);
      const rows = [];
      for (const u of realUsers()) {
        const a = store.coll(u, "attempts");
        if (a.has(params.id)) rows.push({ learner: u, ...a.get(params.id) });
      }
      const solved = rows.filter((r) => r.history.some((h) => h.passedAll));
      const times = solved
        .map((r) => r.history.find((h) => h.passedAll).seconds)
        .sort((a, b) => a - b);
      return {
        scenario: params.id,
        learners: rows.length,
        solved: solved.length,
        solveRatePct: rows.length ? Math.round((1000 * solved.length) / rows.length) / 10 : 0,
        medianSolveSeconds: times.length ? times[Math.floor(times.length / 2)] : null,
        avgHintsOnSolve: solved.length
          ? Math.round(
              (10 * solved.reduce((s, r) => s + r.history.find((h) => h.passedAll).hintsUsed, 0)) /
                solved.length,
            ) / 10
          : null,
        leaderboard: rows
          .filter((r) => r.best)
          .sort((a, b) => b.best.score - a.best.score)
          .slice(0, 20)
          .map((r) => ({ learner: r.learner, score: r.best.score, max: r.best.max })),
      };
    },
    staff,
  );
  route(
    "get",
    "/admin/audit",
    ({ user, query }) => {
      rl(user);
      return {
        entries: audit.tail(Math.min(500, Number(query.limit) || 100), {
          actor: query.actor,
          action: query.action,
        }),
        chainValid: audit.verify(),
      };
    },
    staff,
  );

  // ------------------------------------------------------------------ WebSocket: /ws/netlab?token=…
  const onUpgrade = (req, socket) => {
    try {
      const url = new URL(req.url, "http://x");
      if (url.pathname !== "/ws/netlab") {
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
      const ws = acceptUpgrade(req, socket);
      if (!ws) return;
      hub.attachSocket(ws, user);
    } catch (e) {
      log.error("ws upgrade failed", { err: String(e) });
      try {
        socket.destroy();
      } catch {
        /* already gone */
      }
    }
  };

  const svc = createService({
    name: "netlab",
    router,
    authenticate,
    log,
    onUpgrade,
    maxBody: 2_000_000,
  });
  const { server } = svc;
  const close = async () => {
    hub.close();
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  };
  const origClose = server.close.bind(server);
  server.close = (cb) => {
    hub.close();
    origClose(cb);
    server.closeAllConnections?.();
    return server;
  };
  return { server, cfg, store, audit, hub, projects, router, close, catalogue };
}
