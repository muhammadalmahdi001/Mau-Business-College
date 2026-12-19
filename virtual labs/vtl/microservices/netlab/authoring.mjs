// Scenario authoring for trainers. A trainer takes any topology (a template or a project's own), breaks it with faults, writes the
// objectives as checks and the reference solution as configuration. Before the scenario is accepted the service proves it works:
// the objectives must FAIL on the broken lab and ALL pass once the solution is applied. A scenario nobody can finish, or one that
// is already finished, never reaches learners. Custom scenarios share the catalogue with the built-in ones.
import crypto from "node:crypto";
import { need, clone } from "./addr.mjs";
import { TEMPLATE_CATALOGUE, buildTemplate } from "./templates.mjs";
import { FAULTS, applyFault } from "./faults.mjs";
import { validateCheck, runChecks, CHECK_TYPES } from "./checks.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { applyConfigText, HostShell } from "./cli.mjs";
import {
  validateTopology,
  DEVICE_KINDS,
  makeDevice,
  makeInterface,
  emptyTopology,
} from "./topology.mjs";

export const LIMITS = {
  title: [5, 100],
  briefing: [20, 2000],
  objectives: 20,
  hints: 8,
  faults: 8,
  solutionSteps: 40,
  configChars: 8000,
  minutes: [5, 240],
  topics: 8,
};

const rangeOk = (s, [lo, hi], what) =>
  need(
    typeof s === "string" && s.trim().length >= lo && s.length <= hi,
    `${what} must be ${lo}-${hi} characters`,
  );

export const slug = (title) =>
  `C-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)}-${crypto.randomBytes(2).toString("hex")}`;

// Rebuild a topology from an exported document, filling defaults, so a hand-edited file cannot crash the simulator.
export const sanitiseTopology = (doc, scope) => {
  need(
    doc &&
      typeof doc === "object" &&
      doc.devices &&
      typeof doc.devices === "object" &&
      Array.isArray(doc.links),
    "topology must be an exported lab {devices, links}",
  );
  need(
    Object.keys(doc.devices).length <= 60 && doc.links.length <= 160,
    "The topology is too large for a scenario (60 devices, 160 links)",
  );
  const t = emptyTopology(String(doc.name || "Scenario base"));
  t.scope = scope;
  for (const [id, d] of Object.entries(doc.devices)) {
    need(
      d &&
        DEVICE_KINDS.includes(d.kind) &&
        d.id === id &&
        d.interfaces &&
        typeof d.interfaces === "object",
      `Device ${id} is malformed`,
    );
    const dev = { ...makeDevice(scope, d.kind, id), ...clone(d), interfaces: {} };
    for (const [n, i] of Object.entries(d.interfaces)) {
      need(i && i.name === n, `Interface ${id} ${n} is malformed`);
      dev.interfaces[n] = { ...makeInterface(scope, id, n, d.kind), ...clone(i) };
    }
    t.devices[id] = dev;
  }
  for (const l of doc.links) {
    need(
      l && l.a && l.b && l.a.dev && l.a.ifc && l.b.dev && l.b.ifc,
      "Every link needs a and b ends",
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
  need(v.errors.length === 0, "The base topology is invalid", v.errors);
  return t;
};

export const validateDefinition = (def) => {
  need(def && typeof def === "object", "The scenario must be a JSON object");
  rangeOk(def.title, LIMITS.title, "title");
  rangeOk(def.briefing, LIMITS.briefing, "briefing");
  need(
    ["beginner", "intermediate", "advanced"].includes(def.level),
    "level must be beginner, intermediate or advanced",
  );
  need(
    Number.isInteger(def.minutes) &&
      def.minutes >= LIMITS.minutes[0] &&
      def.minutes <= LIMITS.minutes[1],
    `minutes must be ${LIMITS.minutes.join("-")}`,
  );
  need(
    Array.isArray(def.topics ?? []) &&
      (def.topics ?? []).length <= LIMITS.topics &&
      (def.topics ?? []).every((t) => typeof t === "string" && t.length <= 40),
    `topics: at most ${LIMITS.topics} short strings`,
  );
  need(
    !!def.template !== !!def.topology,
    'give exactly one of "template" (a catalogue id) or "topology" (an exported lab)',
  );
  if (def.template)
    need(TEMPLATE_CATALOGUE[def.template], `Unknown template "${def.template}"`, {
      templates: Object.keys(TEMPLATE_CATALOGUE),
    });
  const faults = def.faults ?? [];
  need(Array.isArray(faults) && faults.length <= LIMITS.faults, `at most ${LIMITS.faults} faults`);
  for (const f of faults)
    need(f && FAULTS[f.type], `Unknown fault "${f?.type}"`, { faults: Object.keys(FAULTS) });
  need(
    Array.isArray(def.objectives) &&
      def.objectives.length >= 1 &&
      def.objectives.length <= LIMITS.objectives,
    `1-${LIMITS.objectives} objectives are required`,
  );
  const ids = new Set();
  for (const o of def.objectives) {
    validateCheck(o);
    need(
      typeof o.title === "string" && o.title.length >= 3 && o.title.length <= 120,
      `Objective ${o.id} needs a title of 3-120 characters`,
    );
    need(
      Number.isInteger(o.points ?? 1) && (o.points ?? 1) >= 1 && (o.points ?? 1) <= 20,
      `Objective ${o.id}: points must be 1-20`,
    );
    need(!ids.has(o.id), `Duplicate objective id ${o.id}`);
    ids.add(o.id);
  }
  need(
    Array.isArray(def.hints) &&
      def.hints.length >= 2 &&
      def.hints.length <= LIMITS.hints &&
      def.hints.every((h) => typeof h === "string" && h.length >= 3 && h.length <= 300),
    `2-${LIMITS.hints} hints of 3-300 characters are required (from vague to specific)`,
  );
  need(
    Array.isArray(def.solution) &&
      def.solution.length >= 1 &&
      def.solution.length <= LIMITS.solutionSteps,
    "A reference solution is required",
  );
  for (const s of def.solution) {
    need(s && typeof s.device === "string", "Every solution step needs a device");
    need(
      (typeof s.config === "string" && s.config.length <= LIMITS.configChars) ||
        (Array.isArray(s.shell) &&
          s.shell.length <= 20 &&
          s.shell.every((x) => typeof x === "string" && x.length <= 300)),
      'A solution step needs "config" text or "shell" commands',
    );
  }
  return true;
};

const baseTopology = (def, scope) =>
  def.template ? buildTemplate(def.template, scope) : sanitiseTopology(def.topology, scope);

export const instantiateDefinition = (def, scope = "p") => {
  const topology = baseTopology(def, scope);
  const faults = (def.faults ?? []).map((f) => applyFault(topology, f));
  return { topology, runtime: newRuntime(), faults };
};

export const applyDefinitionSolution = (def, topology, runtime) => {
  const net = new Network(topology, runtime, {});
  for (const step of def.solution) {
    need(topology.devices[step.device], `The solution mentions unknown device ${step.device}`);
    if (step.config) {
      const r = applyConfigText(net, step.device, step.config);
      need(
        r.errors.length === 0,
        `Solution step for ${step.device} has invalid configuration`,
        r.errors,
      );
    }
    for (const cmd of step.shell || []) new HostShell(net, step.device).exec(cmd);
  }
  net.invalidate();
  return net;
};

// The quality gate: the scenario must be broken before the solution and fully solved after it.
export const verifyDefinition = (def) => {
  validateDefinition(def);
  const checks = def.objectives.map((o) => ({ points: 1, ...o }));
  const start = instantiateDefinition(def);
  const before = runChecks(start.topology, start.runtime, checks);
  need(
    !before.passedAll,
    "Every objective already passes on the broken lab: the scenario teaches nothing. Add a fault or a harder objective.",
  );
  const solved = instantiateDefinition(def);
  const net = applyDefinitionSolution(def, solved.topology, solved.runtime);
  const after = runChecks(solved.topology, net.rt, checks);
  need(
    after.passedAll,
    "The reference solution does not satisfy every objective",
    after.results.filter((r) => !r.passed).map((r) => ({ objective: r.id, detail: r.detail })),
  );
  need(after.score > before.score, "Applying the solution did not raise the score");
  return {
    ok: true,
    before: {
      score: before.score,
      max: before.max,
      failing: before.results.filter((r) => !r.passed).map((r) => r.id),
    },
    after: { score: after.score, max: after.max },
    faults: start.faults.map((f) => ({ type: f.type, symptom: f.symptom })),
    checkTypesUsed: [...new Set(checks.map((c) => c.type))].sort(),
  };
};

// Turn a stored definition into the shape scenarios.mjs works with (so the built-in machinery serves custom labs too).
export const toScenario = (stored) => {
  const def = stored.def;
  return {
    id: stored.id,
    title: def.title,
    level: def.level,
    minutes: def.minutes,
    template: def.template ?? "custom",
    topics: def.topics ?? [],
    briefing: def.briefing,
    faults: def.faults ?? [],
    objectives: def.objectives.map((o) => ({ points: 1, ...o })),
    hints: def.hints,
    solution: def.solution,
    topologyDoc: def.topology ?? null,
    custom: true,
    author: stored.author,
  };
};

export const CHECKS_HELP = CHECK_TYPES;
