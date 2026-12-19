// Project service. A project is one learner's lab: the topology document, the persistent runtime state of the simulation
// (MAC tables, ARP caches, NAT translations, DHCP leases), the CLI sessions of every device, and, when it was started from a
// scenario, the attempts and hints used. All of it lives in the shared per-learner store, with quota and audit.
import crypto from "node:crypto";
import { HttpError } from "../_common/http.mjs";
import { clone, need, nerr } from "./addr.mjs";
import {
  emptyTopology,
  makeDevice,
  makeInterface,
  addDevice,
  removeDevice,
  renameDevice,
  connect,
  removeLink,
  getDevice,
  validateTopology,
  summarise,
  fromCanvas,
  toCanvas,
  cloneTopology,
  DEVICE_KINDS,
  LIMITS,
} from "./topology.mjs";
import { buildTemplate, listTemplates } from "./templates.mjs";
import { Network, newRuntime } from "./sim.mjs";
import {
  getScenario,
  instantiate,
  gradeScenario,
  publicScenario,
  applySolution,
  listScenarios,
} from "./scenarios.mjs";
import { applyFault, randomFault } from "./faults.mjs";
import { writePcap, readPcap, analyseCapture, makeFilter } from "./pcap.mjs";
import { describeFrame, protocolOf, encodeFrame } from "./packet.mjs";
import { digestOf, diffDigest, eventsFromTrace, appendLogs, readLogs } from "./events.mjs";
import { trafficAnalysis } from "./capacity.mjs";
import { validateExam, summariseAttempt } from "./exams.mjs";
import { EXPORTS } from "./exports.mjs";

const newId = (prefix) => `${prefix}${crypto.randomBytes(5).toString("hex")}`;
const NAME_RE = /^[^<>"\\\u0000-\u001f]{1,80}$/;
export const HINT_PENALTY_PCT = 5;

export class ProjectService {
  constructor({ store, cfg, audit, hub, provider = null }) {
    Object.assign(this, { store, cfg, audit, hub, provider });
  }

  coll(userId) {
    return this.store.coll(userId, "projects");
  }

  snaps(userId) {
    return this.store.coll(userId, "snapshots");
  }

  caps(userId) {
    return this.store.coll(userId, "captures");
  }

  attempts(userId) {
    return this.store.coll(userId, "attempts");
  }

  // An exam project is read-only once the deadline has passed or the attempt was submitted; staff may still look and run reference tools.
  guardExam(user, p) {
    if (!p.exam || user.role === "trainer" || user.role === "admin") return;
    if (p.exam.locked)
      throw new HttpError(423, "This exam lab is locked: the attempt was submitted");
    if (Date.now() > p.exam.deadline) {
      this.finishAttempt(p.owner, p.exam.id, "time");
      throw new HttpError(423, "Exam time is over: your work was submitted automatically");
    }
  }

  // ---------------------------------------------------------------- lifecycle

  list(ownerId) {
    return this.coll(ownerId)
      .list()
      .map((p) => ({
        id: p.id,
        name: p.name,
        template: p.template ?? null,
        scenario: p.scenario?.id ?? null,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        summary: summarise(p.topology),
        grade: p.scenario?.lastGrade
          ? { score: p.scenario.lastGrade.score, max: p.scenario.lastGrade.max }
          : null,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  load(ownerId, id) {
    const c = this.coll(ownerId);
    if (!c.has(id)) throw new HttpError(404, `Project ${id} not found`);
    return c.get(id);
  }

  persist(ownerId, p) {
    p.updatedAt = Date.now();
    const bytes = Buffer.byteLength(JSON.stringify(p));
    need(
      bytes < 8 * 1048576,
      "Project is too large (over 8 MB): remove devices or clear the runtime state",
    );
    this.coll(ownerId).put(p.id, p);
    this.store.invalidate(ownerId);
    return p;
  }

  create(user, body) {
    const owner = user.id;
    need(
      this.coll(owner).ids().length < this.cfg.maxProjects,
      `You can keep at most ${this.cfg.maxProjects} projects: delete one first`,
    );
    const name = String(body.name || "Untitled lab").trim();
    need(
      NAME_RE.test(name),
      'Project name: 1-80 characters, without < > " \\ or control characters',
    );
    const id = newId("p");
    let topology;
    let template = null;
    let scenario = null;
    let runtime = newRuntime();
    if (body.scenario) {
      const inst = instantiate(body.scenario, id, this.provider);
      topology = inst.topology;
      runtime = inst.runtime;
      template = inst.scenario.template;
      scenario = {
        id: inst.scenario.id,
        startedAt: Date.now(),
        hintsUsed: 0,
        faults: inst.faults.map((f) => ({ type: f.type, title: f.title, symptom: f.symptom })),
        hiddenCauses: inst.faults.map((f) => f.cause),
        hintLog: [],
        lastGrade: null,
        solved: false,
      };
    } else if (body.template) {
      topology = buildTemplate(body.template, id);
      template = body.template;
    } else if (body.canvas) {
      topology = fromCanvas(body.canvas, name);
      topology.scope = id;
    } else if (body.topology) {
      topology = this.importTopology(body.topology, id);
    } else {
      topology = emptyTopology(name);
      topology.scope = id;
    }
    topology.name = name;
    const p = {
      id,
      name,
      owner,
      template,
      scenario,
      topology,
      runtime,
      sessions: {},
      snapshots: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      notes: body.notes || "",
    };
    this.store.assertQuota(owner, Buffer.byteLength(JSON.stringify(p)), this.cfg.userQuotaMb);
    this.persist(owner, p);
    this.audit.write(user.id, "project.create", id, { template, scenario: scenario?.id });
    return this.view(p);
  }

  importTopology(doc, scope) {
    need(
      doc &&
        typeof doc === "object" &&
        doc.devices &&
        typeof doc.devices === "object" &&
        Array.isArray(doc.links),
      "topology must be {devices:{...}, links:[...]} as exported by this lab",
    );
    need(
      Object.keys(doc.devices).length <= LIMITS.devices && doc.links.length <= LIMITS.links,
      "Topology is too large",
    );
    const t = emptyTopology(String(doc.name || "Imported"));
    t.scope = scope;
    t.notes = String(doc.notes || "").slice(0, 4000);
    for (const [id, d] of Object.entries(doc.devices)) {
      need(
        d &&
          typeof d === "object" &&
          DEVICE_KINDS.includes(d.kind) &&
          d.id === id &&
          d.interfaces &&
          typeof d.interfaces === "object",
        `Device ${id} is malformed`,
      );
      const base = makeDevice(scope, d.kind, id);
      // keep what the file says, fall back to defaults for anything missing so a hand-edited export cannot crash the simulator
      const dev = { ...base, ...clone(d), interfaces: {} };
      for (const [name, i] of Object.entries(d.interfaces)) {
        need(i && typeof i === "object" && i.name === name, `Interface ${id} ${name} is malformed`);
        dev.interfaces[name] = { ...makeInterface(scope, id, name, d.kind), ...clone(i) };
      }
      t.devices[id] = dev;
    }
    for (const l of doc.links) {
      need(
        l &&
          l.a &&
          l.b &&
          typeof l.a.dev === "string" &&
          typeof l.a.ifc === "string" &&
          typeof l.b.dev === "string" &&
          typeof l.b.ifc === "string",
        "Every link needs a:{dev,ifc} and b:{dev,ifc}",
      );
      t.links.push({
        id: String(l.id || `L${t.links.length + 1}`),
        a: { dev: l.a.dev, ifc: l.a.ifc },
        b: { dev: l.b.dev, ifc: l.b.ifc },
        up: l.up !== false,
        delayMs: Number(l.delayMs ?? 0.1),
        lossPct: Number(l.lossPct ?? 0),
        bandwidthMbps: Number(l.bandwidthMbps ?? 1000),
      });
    }
    const v = validateTopology(t);
    need(v.errors.length === 0, "Imported topology is invalid", v.errors);
    return t;
  }

  view(p, { full = false } = {}) {
    return {
      id: p.id,
      name: p.name,
      owner: p.owner,
      template: p.template,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      notes: p.notes,
      clock: p.runtime.clock,
      summary: summarise(p.topology),
      topology: p.topology,
      scenario: this.scenarioView(p),
      validation: validateTopology(p.topology),
      ...(full ? { runtime: p.runtime } : {}),
    };
  }

  scenarioView(p) {
    if (!p.scenario) return null;
    const s = getScenario(p.scenario.id, this.provider);
    return {
      ...publicScenario(s),
      startedAt: p.scenario.startedAt,
      hintsUsed: p.scenario.hintsUsed,
      faults: p.scenario.faults,
      lastGrade: p.scenario.lastGrade,
      solved: p.scenario.solved,
      hintsRevealed: p.scenario.hintLog,
    };
  }

  rename(user, ownerId, id, name) {
    need(NAME_RE.test(String(name)), "Invalid project name");
    const p = this.load(ownerId, id);
    p.name = name;
    p.topology.name = name;
    this.persist(ownerId, p);
    return this.view(p);
  }

  remove(user, ownerId, id) {
    this.load(ownerId, id);
    this.coll(ownerId).del(id);
    for (const s of this.snaps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`)))
      this.snaps(ownerId).del(s);
    for (const s of this.caps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`)))
      this.caps(ownerId).del(s);
    this.store.invalidate(ownerId);
    this.audit.write(user.id, "project.delete", id, { owner: ownerId });
    return { deleted: id };
  }

  clone(user, ownerId, id, name) {
    const p = this.load(ownerId, id);
    return this.create(user, { name: name || `${p.name} (copy)`, topology: p.topology });
  }

  exportProject(ownerId, id) {
    const p = this.load(ownerId, id);
    return {
      format: "netlab-project",
      version: 1,
      name: p.name,
      exportedAt: new Date().toISOString(),
      topology: p.topology,
      canvas: toCanvas(p.topology),
    };
  }

  // ---------------------------------------------------------------- running the simulator against a project

  // Build a Network for the project, run `fn(net, p)`, persist runtime (and topology when a command changed it), publish a realtime event.
  async run(
    user,
    ownerId,
    id,
    fn,
    { capture = [], seed, traceLimit, topic = null, persist = true } = {},
  ) {
    const p = this.load(ownerId, id);
    if (persist) this.guardExam(user, p);
    const before = persist ? digestOf(p.topology, p.runtime) : null;
    const net = new Network(p.topology, p.runtime, { capture, seed: seed ?? 1, traceLimit });
    const out = await fn(net, p);
    if (persist) {
      const events = eventsFromTrace(net.trace);
      if (net.dirty || events.length) {
        net.invalidate();
        events.push(...diffDigest(before, digestOf(p.topology, net.rt)));
      }
      appendLogs(net.rt, net.now, events);
      p.runtime = net.rt;
      p.runtime.clock = Math.max(p.runtime.clock || 0, net.now);
      pruneRuntime(p.runtime, net.now);
      this.persist(ownerId, p);
    }
    if (topic && this.hub)
      this.hub.publish(`project:${ownerId}.${id}`, topic, { by: user.id, at: Date.now() });
    return { out, net, project: p };
  }

  saveCapture(user, ownerId, id, net, label) {
    const entries = [];
    for (const [key, arr] of net.captures) {
      const [dev, ifc] = key.split("|");
      for (const e of arr) entries.push({ t: e.t, dev, ifc, dir: e.dir, frame: e.frame });
    }
    if (!entries.length) return null;
    entries.sort((a, b) => a.t - b.t);
    // a frame is seen once on transmit and once on receive; the capture keeps the received copy (what the interface saw)
    const seen = entries.filter((e) => e.dir === "rx");
    const use = seen.length ? seen : entries;
    const pcap = writePcap(use.map((e) => ({ t: e.t, frame: e.frame })));
    const cid = `${id}.c${Date.now().toString(36)}`;
    const doc = {
      id: cid,
      project: id,
      label: label || "capture",
      createdAt: Date.now(),
      packets: use.length,
      pcapB64: pcap.toString("base64"),
      meta: use.map((e) => ({ dev: e.dev, ifc: e.ifc, dir: e.dir })),
    };
    this.store.assertQuota(ownerId, doc.pcapB64.length + 4096, this.cfg.userQuotaMb);
    const ids = this.caps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`))
      .sort();
    while (ids.length >= this.cfg.maxCapturesPerProject) this.caps(ownerId).del(ids.shift());
    this.caps(ownerId).put(cid, doc);
    return { id: cid, packets: doc.packets, bytes: pcap.length };
  }

  listCaptures(ownerId, id) {
    return this.caps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`))
      .map((cid) => {
        const c = this.caps(ownerId).get(cid);
        return { id: c.id, label: c.label, createdAt: c.createdAt, packets: c.packets };
      });
  }

  captureDoc(ownerId, cid) {
    if (!this.caps(ownerId).has(cid)) throw new HttpError(404, `Capture ${cid} not found`);
    return this.caps(ownerId).get(cid);
  }

  capturePackets(ownerId, cid, { filter = "", limit = 500, offset = 0 } = {}) {
    const c = this.captureDoc(ownerId, cid);
    const { packets } = readPcap(Buffer.from(c.pcapB64, "base64"));
    const f = makeFilter(filter);
    const rows = [];
    packets.forEach((p, i) => {
      if (!f(p.frame)) return;
      rows.push({
        no: i + 1,
        t: Math.round(p.t * 1000) / 1000,
        where: c.meta[i] ? `${c.meta[i].dev} ${c.meta[i].ifc}` : "",
        src: p.frame.payload.src ?? p.frame.src,
        dst: p.frame.payload.dst ?? p.frame.dst,
        protocol: protocolOf(p.frame),
        length: p.bytes.length,
        vlan: p.frame.vlan,
        info: describeFrame(p.frame),
        hex: p.bytes.subarray(0, 64).toString("hex"),
      });
    });
    return { total: rows.length, packets: rows.slice(offset, offset + limit) };
  }

  captureAnalysis(ownerId, cid) {
    const c = this.captureDoc(ownerId, cid);
    const { packets, skipped } = readPcap(Buffer.from(c.pcapB64, "base64"));
    return { id: cid, skipped, ...analyseCapture(packets) };
  }

  deleteCapture(user, ownerId, cid) {
    this.captureDoc(ownerId, cid);
    this.caps(ownerId).del(cid);
    this.store.invalidate(ownerId);
    return { deleted: cid };
  }

  analysePcapUpload(buf) {
    const { packets, skipped, truncated } = readPcap(buf, { maxPackets: 50000 });
    return { skipped, truncated, ...analyseCapture(packets) };
  }

  // ---------------------------------------------------------------- topology editing

  edit(user, ownerId, id, fn) {
    const p = this.load(ownerId, id);
    this.guardExam(user, p);
    const before = digestOf(p.topology, p.runtime);
    const result = fn(p.topology, p);
    p.runtime = this.pruneForTopology(p.runtime, p.topology);
    appendLogs(
      p.runtime,
      p.runtime.clock || 0,
      diffDigest(before, digestOf(p.topology, p.runtime)),
    );
    this.persist(ownerId, p);
    if (this.hub)
      this.hub.publish(`project:${ownerId}.${id}`, "topology", { by: user.id, at: Date.now() });
    return { result, topology: p.topology, validation: validateTopology(p.topology) };
  }

  pruneForTopology(rt, topo) {
    for (const k of ["mac", "arp", "nat", "dhcp", "sessions", "counters", "aclHits", "snooping"]) {
      for (const dev of Object.keys(rt[k] || {})) if (!topo.devices[dev]) delete rt[k][dev];
    }
    return rt;
  }

  addDevice(user, ownerId, id, { kind, name, x, y }) {
    return this.edit(user, ownerId, id, (t) => {
      const dev = addDevice(t, kind, name, { pos: { x: Number(x) || 100, y: Number(y) || 100 } });
      return { id: dev.id, interfaces: Object.keys(dev.interfaces) };
    });
  }

  removeDevice(user, ownerId, id, dev) {
    return this.edit(user, ownerId, id, (t, p) => {
      removeDevice(t, dev);
      delete p.sessions[dev];
      return { removed: dev };
    });
  }

  renameDevice(user, ownerId, id, dev, to) {
    return this.edit(user, ownerId, id, (t, p) => {
      renameDevice(t, dev, to);
      if (p.sessions[dev]) {
        p.sessions[to] = p.sessions[dev];
        delete p.sessions[dev];
      }
      return { id: to };
    });
  }

  moveDevice(user, ownerId, id, dev, x, y) {
    return this.edit(user, ownerId, id, (t) => {
      const d = getDevice(t, dev);
      d.pos = { x: Number(x), y: Number(y) };
      return d.pos;
    });
  }

  connect(user, ownerId, id, body) {
    return this.edit(user, ownerId, id, (t) =>
      connect(
        t,
        { dev: body.a, ifc: body.aIfc },
        { dev: body.b, ifc: body.bIfc },
        { delayMs: body.delayMs, lossPct: body.lossPct, bandwidthMbps: body.bandwidthMbps },
      ),
    );
  }

  setLink(user, ownerId, id, linkId, patch) {
    return this.edit(user, ownerId, id, (t) => {
      const l = t.links.find((x) => x.id === linkId);
      need(l, `Unknown link ${linkId}`);
      if (patch.up !== undefined) l.up = !!patch.up;
      for (const k of ["delayMs", "lossPct", "bandwidthMbps"])
        if (patch[k] !== undefined) {
          need(
            Number.isFinite(Number(patch[k])) && Number(patch[k]) >= 0,
            `${k} must be a non-negative number`,
          );
          l[k] = Number(patch[k]);
        }
      need(l.lossPct <= 100, "lossPct must be at most 100");
      return l;
    });
  }

  disconnect(user, ownerId, id, linkId) {
    return this.edit(user, ownerId, id, (t) => removeLink(t, linkId));
  }

  // ---------------------------------------------------------------- snapshots

  snapshot(user, ownerId, id, label = "") {
    const p = this.load(ownerId, id);
    const ids = this.snaps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`));
    need(
      ids.length < this.cfg.maxSnapshotsPerProject,
      `At most ${this.cfg.maxSnapshotsPerProject} snapshots per project: delete an old one`,
    );
    p.snapshots = (p.snapshots || 0) + 1;
    const sid = `${id}.s${p.snapshots}`;
    const doc = {
      id: sid,
      project: id,
      label: String(label).slice(0, 80) || `Snapshot ${p.snapshots}`,
      createdAt: Date.now(),
      topology: cloneTopology(p.topology),
      runtime: clone(p.runtime),
    };
    this.store.assertQuota(ownerId, Buffer.byteLength(JSON.stringify(doc)), this.cfg.userQuotaMb);
    this.snaps(ownerId).put(sid, doc);
    this.persist(ownerId, p);
    return { id: sid, label: doc.label, createdAt: doc.createdAt };
  }

  listSnapshots(ownerId, id) {
    return this.snaps(ownerId)
      .ids()
      .filter((x) => x.startsWith(`${id}.`))
      .map((sid) => {
        const s = this.snaps(ownerId).get(sid);
        return {
          id: s.id,
          label: s.label,
          createdAt: s.createdAt,
          devices: Object.keys(s.topology.devices).length,
        };
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  restore(user, ownerId, id, sid) {
    const p = this.load(ownerId, id);
    need(sid.startsWith(`${id}.`) && this.snaps(ownerId).has(sid), `Snapshot ${sid} not found`);
    const s = this.snaps(ownerId).get(sid);
    p.topology = cloneTopology(s.topology);
    p.runtime = clone(s.runtime);
    this.persist(ownerId, p);
    this.audit.write(user.id, "project.restore", id, { snapshot: sid });
    return this.view(p);
  }

  deleteSnapshot(user, ownerId, id, sid) {
    need(sid.startsWith(`${id}.`) && this.snaps(ownerId).has(sid), `Snapshot ${sid} not found`);
    this.snaps(ownerId).del(sid);
    this.store.invalidate(ownerId);
    return { deleted: sid };
  }

  snapshotTopology(ownerId, id, sid) {
    need(sid.startsWith(`${id}.`) && this.snaps(ownerId).has(sid), `Snapshot ${sid} not found`);
    return this.snaps(ownerId).get(sid).topology;
  }

  resetRuntime(user, ownerId, id) {
    const p = this.load(ownerId, id);
    p.runtime = newRuntime();
    p.sessions = {};
    this.persist(ownerId, p);
    return { reset: true };
  }

  // ---------------------------------------------------------------- faults

  injectFault(user, ownerId, id, spec) {
    const p = this.load(ownerId, id);
    const info = applyFault(p.topology, spec);
    this.persist(ownerId, p);
    this.audit.write(user.id, "project.fault", id, { type: spec.type });
    return info;
  }

  randomFault(user, ownerId, id, seed) {
    const p = this.load(ownerId, id);
    const spec = randomFault(p.topology, seed ?? Date.now() % 100000);
    const info = applyFault(p.topology, spec);
    this.persist(ownerId, p);
    this.audit.write(user.id, "project.fault", id, { type: spec.type, random: true });
    return {
      symptom: info.symptom,
      hints: info.hints.slice(0, 1),
      title: info.title,
      spec: user.role === "student" ? undefined : spec,
    };
  }

  // ---------------------------------------------------------------- scenarios: grading, hints, solutions, progress

  requireScenario(p) {
    if (!p.scenario) throw new HttpError(409, "This project was not started from a scenario");
    return getScenario(p.scenario.id, this.provider);
  }

  grade(user, ownerId, id) {
    const p = this.load(ownerId, id);
    const s = this.requireScenario(p);
    const g = gradeScenario(s, p.topology, p.runtime);
    const penalty = Math.min(50, p.scenario.hintsUsed * HINT_PENALTY_PCT);
    const adjusted = Math.round(g.score * (100 - penalty)) / 100;
    const grade = {
      ...g,
      hintsUsed: p.scenario.hintsUsed,
      penaltyPct: penalty,
      finalScore: adjusted,
      gradedAt: Date.now(),
    };
    p.scenario.lastGrade = {
      score: grade.finalScore,
      max: g.max,
      percent: g.max ? Math.round((1000 * adjusted) / g.max) / 10 : 0,
      passedAll: g.passedAll,
      results: g.results.map((r) => ({ id: r.id, passed: r.passed })),
    };
    if (g.passedAll) p.scenario.solved = true;
    this.persist(ownerId, p);
    // attempts ledger (best score per scenario)
    const a = this.attempts(ownerId);
    const cur = a.has(s.id) ? a.get(s.id) : { scenario: s.id, best: null, history: [] };
    cur.history.push({
      at: Date.now(),
      project: id,
      score: grade.finalScore,
      max: g.max,
      hintsUsed: p.scenario.hintsUsed,
      passedAll: g.passedAll,
      seconds: Math.round((Date.now() - p.scenario.startedAt) / 1000),
    });
    if (cur.history.length > 100) cur.history.splice(0, cur.history.length - 100);
    if (!cur.best || grade.finalScore > cur.best.score)
      cur.best = { score: grade.finalScore, max: g.max, at: Date.now(), project: id };
    a.put(s.id, cur);
    if (this.hub)
      this.hub.publish(`project:${ownerId}.${id}`, "graded", {
        score: grade.finalScore,
        max: g.max,
        passedAll: g.passedAll,
      });
    this.audit.write(user.id, "scenario.grade", id, {
      scenario: s.id,
      score: grade.finalScore,
      max: g.max,
    });
    return grade;
  }

  hint(user, ownerId, id) {
    const p = this.load(ownerId, id);
    if (p.exam) throw new HttpError(403, "Hints are not available during an exam");
    this.guardExam(user, p);
    const s = this.requireScenario(p);
    const n = p.scenario.hintLog.length;
    if (n >= s.hints.length)
      return { hint: null, remaining: 0, note: "No more hints. Ask your trainer." };
    const text = s.hints[n];
    p.scenario.hintLog.push(text);
    p.scenario.hintsUsed = p.scenario.hintLog.length;
    this.persist(ownerId, p);
    return {
      hint: text,
      number: n + 1,
      remaining: s.hints.length - n - 1,
      penaltyPct: Math.min(50, p.scenario.hintsUsed * HINT_PENALTY_PCT),
    };
  }

  reveal(user, ownerId, id) {
    const p = this.load(ownerId, id);
    const s = this.requireScenario(p);
    return { causes: p.scenario.hiddenCauses, solution: s.solution, hints: s.hints };
  }

  solve(user, ownerId, id) {
    const p = this.load(ownerId, id);
    const s = this.requireScenario(p);
    const net = applySolution(p.topology, p.runtime, s);
    p.runtime = net.rt;
    this.persist(ownerId, p);
    this.audit.write(user.id, "scenario.solve", id, { scenario: s.id, owner: ownerId });
    return { applied: s.solution.length, grade: gradeScenario(s, p.topology, p.runtime) };
  }

  progress(ownerId) {
    const rows = this.attempts(ownerId).list();
    const all = listScenarios(this.provider);
    const done = new Set(
      rows.filter((r) => r.best && r.history.some((h) => h.passedAll)).map((r) => r.scenario),
    );
    return {
      completed: done.size,
      total: all.length,
      scenarios: all.map((s) => {
        const r = rows.find((x) => x.scenario === s.id);
        return {
          id: s.id,
          title: s.title,
          level: s.level,
          points: s.points,
          attempts: r?.history.length ?? 0,
          best: r?.best ?? null,
          completed: done.has(s.id),
        };
      }),
    };
  }

  // ---------------------------------------------------------------- exams

  exams() {
    return this.store.coll("_shared", "exams");
  }

  attemptsOf(userId) {
    return this.store.coll(userId, "exam-attempts");
  }

  createExam(user, body) {
    const e = validateExam(body, (id) => {
      try {
        getScenario(id, this.provider);
        return true;
      } catch {
        return false;
      }
    });
    const id = `X-${e.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 30)}-${crypto.randomBytes(2).toString("hex")}`;
    this.exams().put(id, { id, author: user.id, createdAt: Date.now(), ...e });
    this.audit.write(user.id, "exam.create", id, {
      scenarios: e.scenarios.length,
      minutes: e.minutes,
    });
    return this.exams().get(id);
  }

  listExams(user) {
    return this.exams()
      .list()
      .filter(
        (e) => !e.assignedTo.length || e.assignedTo.includes(user.id) || user.role !== "student",
      )
      .map((e) => ({
        id: e.id,
        title: e.title,
        minutes: e.minutes,
        scenarios: e.scenarios.length,
        passMarkPct: e.passMarkPct,
        author: e.author,
        status: user.role === "student" ? this.attemptStatus(user.id, e.id) : undefined,
      }));
  }

  getExam(user, id) {
    if (!this.exams().has(id)) throw new HttpError(404, `Exam ${id} not found`);
    const e = this.exams().get(id);
    if (user.role === "student" && e.assignedTo.length && !e.assignedTo.includes(user.id))
      throw new HttpError(403, "This exam is not assigned to you");
    return e;
  }

  attemptStatus(userId, examId) {
    const a = this.attemptsOf(userId).has(examId) ? this.attemptsOf(userId).get(examId) : null;
    if (!a) return "not-started";
    if (a.submittedAt) return "submitted";
    return Date.now() > a.deadline ? "expired" : "in-progress";
  }

  startExam(user, id) {
    const e = this.getExam(user, id);
    need(
      !this.attemptsOf(user.id).has(id),
      "You have already started this exam: one attempt per learner (ask your trainer to reset it)",
    );
    const projects = {};
    for (const sid of e.scenarios) {
      const s = getScenario(sid, this.provider);
      const p = this.create(user, { name: `[exam] ${s.title}`.slice(0, 80), scenario: sid });
      const doc = this.load(user.id, p.id);
      doc.exam = { id, deadline: Date.now() + e.minutes * 60000, locked: false, hints: false };
      doc.scenario.hintsUsed = 0;
      this.persist(user.id, doc);
      projects[sid] = p.id;
    }
    const attempt = {
      examId: id,
      learner: user.id,
      startedAt: Date.now(),
      deadline: Date.now() + e.minutes * 60000,
      projects,
      submittedAt: null,
      result: null,
    };
    this.attemptsOf(user.id).put(id, attempt);
    this.audit.write(user.id, "exam.start", id, {});
    return this.attemptView(attempt, e);
  }

  attemptView(a, e) {
    return {
      exam: {
        id: e.id,
        title: e.title,
        instructions: e.instructions,
        minutes: e.minutes,
        passMarkPct: e.passMarkPct,
      },
      startedAt: a.startedAt,
      deadline: a.deadline,
      secondsLeft: a.submittedAt ? 0 : Math.max(0, Math.round((a.deadline - Date.now()) / 1000)),
      projects: a.projects,
      submittedAt: a.submittedAt,
      result: a.result,
      status: a.submittedAt ? "submitted" : "in-progress",
    };
  }

  attempt(user, id) {
    const e = this.getExam(user, id);
    need(this.attemptsOf(user.id).has(id), "You have not started this exam");
    let a = this.attemptsOf(user.id).get(id);
    if (!a.submittedAt && Date.now() > a.deadline) {
      this.finishAttempt(user.id, id, "time");
      a = this.attemptsOf(user.id).get(id);
    }
    return this.attemptView(a, e);
  }

  // Mark every lab of the attempt (no hint penalty exists in exams), lock them and store the result.
  finishAttempt(learner, id, how) {
    const e = this.exams().get(id);
    const a = this.attemptsOf(learner).get(id);
    if (a.submittedAt) return a;
    const grades = [];
    for (const [sid, pid] of Object.entries(a.projects)) {
      const p = this.load(learner, pid);
      const s = getScenario(sid, this.provider);
      const g = gradeScenario(s, p.topology, p.runtime);
      p.scenario.lastGrade = {
        score: g.score,
        max: g.max,
        percent: g.percent,
        passedAll: g.passedAll,
        results: g.results.map((r) => ({ id: r.id, passed: r.passed })),
      };
      p.exam.locked = true;
      p.scenario.solved = g.passedAll;
      this.persist(learner, p);
      grades.push({
        scenario: sid,
        title: s.title,
        score: g.score,
        max: g.max,
        passedAll: g.passedAll,
      });
    }
    a.submittedAt = Date.now();
    a.how = how;
    a.result = summariseAttempt(grades, e.passMarkPct);
    this.attemptsOf(learner).put(id, a);
    this.audit.write(learner, "exam.submit", id, { how, percent: a.result.percent });
    return a;
  }

  submitExam(user, id) {
    this.getExam(user, id);
    need(this.attemptsOf(user.id).has(id), "You have not started this exam");
    const a = this.finishAttempt(user.id, id, "learner");
    return this.attemptView(a, this.exams().get(id));
  }

  resetAttempt(user, learner, id) {
    this.getExam(user, id);
    need(this.attemptsOf(learner).has(id), "That learner has no attempt to reset");
    const a = this.attemptsOf(learner).get(id);
    for (const pid of Object.values(a.projects))
      if (this.coll(learner).has(pid)) this.remove(user, learner, pid);
    this.attemptsOf(learner).del(id);
    this.audit.write(user.id, "exam.reset", id, { learner });
    return { reset: learner };
  }

  gradebook(user, id) {
    const e = this.getExam(user, id);
    const rows = [];
    for (const learner of this.store.users().filter((u) => u !== "_shared")) {
      const c = this.attemptsOf(learner);
      if (!c.has(id)) continue;
      let a = c.get(id);
      if (!a.submittedAt && Date.now() > a.deadline) a = this.finishAttempt(learner, id, "time");
      rows.push({
        learner,
        status: a.submittedAt ? "submitted" : "in-progress",
        result: a.result,
        minutesUsed: a.submittedAt ? Math.round((a.submittedAt - a.startedAt) / 600) / 100 : null,
        how: a.how ?? null,
      });
    }
    rows.sort((x, y) => (y.result?.percent ?? -1) - (x.result?.percent ?? -1));
    return { exam: e, rows };
  }

  // ---------------------------------------------------------------- documentation exports

  exportDoc(ownerId, id, what) {
    const spec = EXPORTS[what];
    if (!spec)
      throw new HttpError(404, `Unknown export "${what}"`, { exports: Object.keys(EXPORTS) });
    const p = this.load(ownerId, id);
    const net = new Network(
      JSON.parse(JSON.stringify(p.topology)),
      JSON.parse(JSON.stringify(p.runtime)),
      { traceLimit: 1 },
    );
    return {
      body: spec.build(p, net),
      type: spec.type,
      filename: `${p.name.replace(/[^A-Za-z0-9._-]+/g, "_")}-${what}.${spec.ext}`,
    };
  }

  // ---------------------------------------------------------------- logs and capacity

  logs(ownerId, id, { device = null, maxSeverity = 7 } = {}) {
    const p = this.load(ownerId, id);
    return { logs: readLogs(p.runtime, { device, maxSeverity }) };
  }

  traffic(ownerId, id, flows) {
    const p = this.load(ownerId, id);
    return trafficAnalysis(p.topology, p.runtime, flows);
  }

  // ---------------------------------------------------------------- CLI sessions per device

  session(p, dev) {
    return p.sessions[dev] || null;
  }

  catalogue() {
    return { templates: listTemplates(), scenarios: listScenarios(this.provider) };
  }
}

// Keep the persistent runtime bounded: drop expired learning, cap each table.
export const pruneRuntime = (rt, now) => {
  for (const [dev, vlans] of Object.entries(rt.mac || {}))
    for (const [v, table] of Object.entries(vlans)) {
      for (const [mac, e] of Object.entries(table)) if (now - e.at > 300000) delete table[mac];
      const keys = Object.keys(table);
      if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete table[k];
      if (!keys.length) delete vlans[v];
      void dev;
    }
  for (const c of Object.values(rt.arp || {}))
    for (const [ip, e] of Object.entries(c)) if (now - e.at > 240000) delete c[ip];
  for (const s of Object.values(rt.sessions || {}))
    if (s.length > 2000) s.splice(0, s.length - 2000);
  for (const l of Object.values(rt.snooping || {})) while (l.length > 500) l.shift();
  return rt;
};
