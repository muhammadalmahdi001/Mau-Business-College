// A46 TST — pure rules behind the fifteen A46 test packs: journey definitions, load and peak-load verdicts, bundle budgets for low bandwidth, viewport and browser matrices, static accessibility and responsiveness scans of the frontend source, security scans, backup comparison, disaster-recovery plan checks, performance baselines and user-acceptance sign-off. No Prisma here.
/* ---------- TST004 journeys ---------- */
export type JourneyStep = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  as: string;
  expect: number[];
  body?: unknown;
  save?: Record<string, string>;
};
export type Journey = { id: string; title: string; steps: JourneyStep[] };
/** Values the test harness supplies up front through the VARS environment variable (a seeded course, assessment and student). */
export const SEEDED_VARS = [
  "studentEmail",
  "studentPassword",
  "assessmentId",
  "courseId",
  "userId",
];
export const journeyProblems = (j: Journey, knownRoutes?: Set<string>): string[] => {
  const p: string[] = [];
  if (!/^[a-z0-9-]{3,40}$/.test(j.id)) p.push(`${j.id}: id must be lower-case words.`);
  if (j.steps.length < 2) p.push(`${j.id}: a journey needs at least two steps.`);
  const vars = new Set<string>(SEEDED_VARS);
  j.steps.forEach((s, i) => {
    if (!s.path.startsWith("/api/")) p.push(`${j.id} step ${i + 1}: path must start with /api/.`);
    if (!s.expect.length) p.push(`${j.id} step ${i + 1}: say which status codes are expected.`);
    for (const m of s.path.matchAll(/\{(\w+)\}/g))
      if (!vars.has(m[1]))
        p.push(`${j.id} step ${i + 1}: {${m[1]}} is used before a step saves it.`);
    for (const k of Object.keys(s.save ?? {})) vars.add(k);
    if (knownRoutes && !routeKnown(s.method, s.path, knownRoutes))
      p.push(
        `${j.id} step ${i + 1}: no route ${s.method} ${s.path.replace(/\{\w+\}/g, ":id")} in the route map.`,
      );
  });
  return p;
};
const norm = (p: string) =>
  p
    .replace(/\?.*$/, "")
    .replace(/\{\w+\}|:\w+/g, ":id")
    .replace(/\/+$/, "");
export const routeKnown = (m: string, path: string, known: Set<string>) =>
  known.has(`${m} ${norm(path)}`);
export const routeSet = (lines: string[]) =>
  new Set(
    lines
      .map((l) => {
        const x = /^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)/.exec(l.replace(/^[|\s`-]+/, ""));
        return x ? `${x[1]} ${norm(x[2])}` : "";
      })
      .filter(Boolean),
  );
export type StepResult = { ok: boolean; status: number; ms: number };
export const journeyVerdict = (steps: StepResult[], budgetMs = 3000) => ({
  passed: steps.every((s) => s.ok),
  slow: steps.filter((s) => s.ms > budgetMs).length,
  failedAt: steps.findIndex((s) => !s.ok),
});
export const substitute = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
export const pick = (obj: any, path: string) =>
  path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

/* ---------- TST027 / TST028 load ---------- */
export type LoadReport = {
  users: number;
  durationSec: number;
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
  rps: number;
};
export const percentile = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
export const summarise = (
  ms: number[],
  errors: number,
  users: number,
  durationSec: number,
): LoadReport => ({
  users,
  durationSec,
  requests: ms.length + errors,
  errors,
  p50: percentile(ms, 50),
  p95: percentile(ms, 95),
  p99: percentile(ms, 99),
  rps: Math.round(((ms.length + errors) / Math.max(1, durationSec)) * 10) / 10,
});
export type Budget = { minUsers: number; maxP95Ms: number; maxErrorPct: number };
export const LOAD_BUDGET: Budget = { minUsers: 200, maxP95Ms: 1500, maxErrorPct: 1 };
export const PEAK_BUDGET: Budget = { minUsers: 500, maxP95Ms: 2500, maxErrorPct: 0.5 };
export function loadVerdict(r: LoadReport, b: Budget): { pass: boolean; problems: string[] } {
  const p: string[] = [];
  if (r.users < b.minUsers)
    p.push(`Only ${r.users} users; the budget needs at least ${b.minUsers}.`);
  const errPct = r.requests ? (r.errors / r.requests) * 100 : 100;
  if (errPct > b.maxErrorPct)
    p.push(`Error rate ${errPct.toFixed(2)}% is above ${b.maxErrorPct}%.`);
  if (r.p95 > b.maxP95Ms) p.push(`p95 ${r.p95} ms is above ${b.maxP95Ms} ms.`);
  if (r.durationSec < 30) p.push("Run for at least 30 seconds.");
  return { pass: !p.length, problems: p };
}
/** Peak load for an exam: everyone starts within a minute, saves answers every 30 s, and submits within the last two minutes. Returns the request count per second the plan puts on the server. */
export function examPeakPlan(students: number, durationMin: number, saveEverySec = 30) {
  const starts = students;
  const saves = Math.floor((durationMin * 60) / saveEverySec) * students;
  const submits = students;
  const peakRps = Math.round((students / 60 + students / 120) * 10) / 10;
  return {
    starts,
    saves,
    submits,
    total: starts + saves + submits,
    peakRps,
    steadyRps: Math.round((students / saveEverySec) * 10) / 10,
  };
}

/* ---------- TST026 low bandwidth ---------- */
export type Asset = { name: string; gzipKb: number; kind: "js" | "css" | "img" | "font" | "other" };
export const BANDWIDTH = {
  firstLoadKb: 350,
  jsKb: 250,
  imageKb: 150,
  perRouteJsKb: 120,
  apiJsonKb: 200,
};
export function bundleProblems(assets: Asset[], b = BANDWIDTH): string[] {
  const p: string[] = [];
  const js = assets.filter((a) => a.kind === "js");
  const entry = js.filter((a) => /(index|main|entry|vendor)/i.test(a.name));
  const first =
    entry.reduce((s, a) => s + a.gzipKb, 0) +
    assets.filter((a) => a.kind === "css").reduce((s, a) => s + a.gzipKb, 0);
  if (first > b.firstLoadKb)
    p.push(
      `First-load JS and CSS is ${Math.round(first)} KB gzipped; the budget is ${b.firstLoadKb} KB.`,
    );
  for (const a of js)
    if (a.gzipKb > b.perRouteJsKb && !entry.includes(a))
      p.push(
        `${a.name} is ${Math.round(a.gzipKb)} KB gzipped; route chunks should stay under ${b.perRouteJsKb} KB.`,
      );
  for (const a of assets.filter((x) => x.kind === "img"))
    if (a.gzipKb > b.imageKb)
      p.push(`${a.name} is ${Math.round(a.gzipKb)} KB; compress images to under ${b.imageKb} KB.`);
  return p;
}
export const transferSeconds = (kb: number, kbps: number) =>
  Math.round(((kb * 8) / kbps) * 10) / 10;
export const THROTTLE = {
  slow3g: { kbps: 400, latencyMs: 400 },
  fast3g: { kbps: 1600, latencyMs: 150 },
};
export const lowBandwidthVerdict = (
  firstLoadKb: number,
  profile: keyof typeof THROTTLE,
  maxSec = 8,
) => {
  const t =
    transferSeconds(firstLoadKb, THROTTLE[profile].kbps) + (THROTTLE[profile].latencyMs * 6) / 1000;
  return { seconds: Math.round(t * 10) / 10, pass: t <= maxSec };
};

/* ---------- TST023 / TST024 / TST025 static scans ---------- */
export type Issue = { file: string; line: number; rule: string; detail: string };
const lineOf = (src: string, idx: number) => src.slice(0, idx).split("\n").length;
export function scanA11y(file: string, src: string): Issue[] {
  const out: Issue[] = [];
  for (const m of src.matchAll(/<img\b[^>]*>/g))
    if (!/\balt\s*=/.test(m[0]))
      out.push({ file, line: lineOf(src, m.index!), rule: "img-alt", detail: "<img> without alt" });
  for (const m of src.matchAll(
    /<button\b([^>]*)>\s*(<[^>]+\/>|<svg[\s\S]*?<\/svg>|<i\b[^>]*><\/i>)\s*<\/button>/g,
  ))
    if (!/aria-label|title=/.test(m[1]))
      out.push({
        file,
        line: lineOf(src, m.index!),
        rule: "button-name",
        detail: "icon-only button without aria-label",
      });
  for (const m of src.matchAll(/<(div|span)\b[^>]*\bonClick=[^>]*>/g))
    if (!/role=|tabIndex|onKeyDown/.test(m[0]))
      out.push({
        file,
        line: lineOf(src, m.index!),
        rule: "click-div",
        detail: `<${m[1]}> with onClick is not keyboard accessible`,
      });
  for (const m of src.matchAll(/<input\b[^>]*>/g))
    if (
      !/type=["'](hidden|submit|button|checkbox|radio)["']/.test(m[0]) &&
      !/aria-label|aria-labelledby|\bid=/.test(m[0])
    )
      out.push({
        file,
        line: lineOf(src, m.index!),
        rule: "input-label",
        detail: "<input> without id, aria-label or aria-labelledby",
      });
  for (const m of src.matchAll(/tabIndex=\{?["']?([1-9]\d*)/g))
    out.push({
      file,
      line: lineOf(src, m.index!),
      rule: "tabindex-positive",
      detail: `tabIndex ${m[1]} breaks the natural tab order`,
    });
  if (
    /outline(-none|:\s*none)/.test(src) &&
    !/focus-visible|focus:ring|focus:outline|:focus/.test(src)
  )
    out.push({
      file,
      line: 1,
      rule: "focus-visible",
      detail: "outline removed with no focus style",
    });
  return out;
}
export function scanResponsive(file: string, src: string): Issue[] {
  const out: Issue[] = [];
  for (const m of src.matchAll(/\bw-\[(\d{3,4})px\]|\bwidth:\s*(\d{3,4})px/g)) {
    const w = Number(m[1] ?? m[2]);
    if (w > 480)
      out.push({
        file,
        line: lineOf(src, m.index!),
        rule: "fixed-width",
        detail: `fixed width ${w}px can overflow a 360px phone`,
      });
  }
  for (const m of src.matchAll(/<table\b/g)) {
    const around = src.slice(Math.max(0, m.index! - 200), m.index!);
    if (!/overflow-x-auto|overflow-auto|table-responsive/.test(around))
      out.push({
        file,
        line: lineOf(src, m.index!),
        rule: "table-scroll",
        detail: "<table> not inside a horizontal scroll container",
      });
  }
  return out;
}
export const htmlProblems = (html: string): string[] => {
  const p: string[] = [];
  if (!/<meta[^>]+name=["']viewport["'][^>]*width=device-width/i.test(html))
    p.push("Missing viewport meta tag with width=device-width.");
  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(html))
    p.push("Zooming is disabled; allow pinch zoom.");
  if (!/<html[^>]+lang=/i.test(html)) p.push("The <html> element has no lang attribute.");
  if (!/<title>[^<]+<\/title>/i.test(html)) p.push("The page has no title.");
  return p;
};
export const VIEWPORTS = [
  { name: "phone-small", w: 360, h: 640 },
  { name: "phone", w: 390, h: 844 },
  { name: "tablet", w: 768, h: 1024 },
  { name: "laptop", w: 1366, h: 768 },
  { name: "desktop", w: 1920, h: 1080 },
] as const;
export const BROWSERS = [
  { name: "chromium", minVersion: 100 },
  { name: "firefox", minVersion: 100 },
  { name: "webkit", minVersion: 15 },
] as const;
export const PAGES = ["/", "/login", "/student", "/trainer", "/admin"] as const;
export function matrixCoverage(
  done: { browser: string; page: string; viewport?: string }[],
  browsers = BROWSERS.map((b) => b.name),
  pages: readonly string[] = PAGES,
  viewports: string[] = [],
) {
  const need: string[] = [];
  for (const b of browsers)
    for (const p of pages)
      for (const v of viewports.length ? viewports : [""]) need.push(`${b}|${p}|${v}`);
  const have = new Set(done.map((d) => `${d.browser}|${d.page}|${d.viewport ?? ""}`));
  const missing = need.filter((n) => !have.has(n));
  return { total: need.length, done: need.length - missing.length, missing: missing.slice(0, 30) };
}
export const horizontalOverflow = (doc: { scrollWidth: number; clientWidth: number }) =>
  doc.scrollWidth > doc.clientWidth + 1;
export const contrastRatio = (fg: [number, number, number], bg: [number, number, number]) => {
  const l = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = (x: [number, number, number]) => 0.2126 * l(x[0]) + 0.7152 * l(x[1]) + 0.0722 * l(x[2]);
  const a = L(fg),
    b = L(bg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
};
export const contrastOk = (ratio: number, large = false) => ratio >= (large ? 3 : 4.5);

/* ---------- TST036 security ---------- */
export type SecFinding = {
  file: string;
  line: number;
  rule: string;
  severity: "high" | "medium" | "low";
  detail: string;
};
export function scanSecurity(file: string, src: string): SecFinding[] {
  const out: SecFinding[] = [];
  const add = (re: RegExp, rule: string, severity: SecFinding["severity"], detail: string) => {
    for (const m of src.matchAll(re))
      out.push({ file, line: lineOf(src, m.index!), rule, severity, detail });
  };
  add(/\beval\s*\(/g, "eval", "high", "eval() runs arbitrary code");
  add(/new Function\s*\(/g, "new-function", "high", "new Function() runs arbitrary code");
  add(new RegExp("\\$(query|execute)Raw" + "Unsafe", "g"), "raw-sql", "high", "unsafe raw SQL");
  add(
    /child_process["']\)?[^;\n]*exec(Sync)?\(\s*[`"'][^`"']*\$\{/g,
    "shell-injection",
    "high",
    "shell command built from input",
  );
  add(
    /Math\.random\(\)[^;\n]*(token|secret|password|nonce|jti)/gi,
    "weak-random",
    "medium",
    "Math.random used for a secret",
  );
  add(
    /(token|secret|password|nonce|jti)[^;\n]*Math\.random\(\)/gi,
    "weak-random",
    "medium",
    "Math.random used for a secret",
  );
  add(/rejectUnauthorized\s*:\s*false/g, "tls-off", "high", "TLS verification turned off");
  add(
    /(password|secret|api[_-]?key)\s*[:=]\s*["'][A-Za-z0-9/+_-]{16,}["']/gi,
    "hardcoded-secret",
    "high",
    "a secret appears to be written in the code",
  );
  add(
    /res\.send\(\s*req\.(query|body|params)/g,
    "reflected-input",
    "medium",
    "request input echoed back without escaping",
  );
  add(/cors\(\{[^}]*origin:\s*["']\*["']/g, "cors-any", "medium", "CORS allows every origin");
  add(
    /innerHTML\s*=|dangerouslySetInnerHTML/g,
    "html-injection",
    "low",
    "raw HTML insertion; check it is sanitised",
  );
  add(/jwt\.verify\([^)]*\)\s*(?!;)[^;]*algorithms/g, "ok", "low", "");
  return out.filter((f) => f.rule !== "ok");
}
export const routeGuardProblems = (src: string): string[] => {
  const p: string[] = [];
  for (const m of src.matchAll(
    /\b(?:ep\(R,\s*"(get|post|put|delete)",\s*"([^"]+)",\s*(\[[^\]]*\]|[A-Z_]+|\w+)\s*,)/g,
  )) {
    const roles = m[3];
    if (/^\[\s*\]$/.test(roles)) p.push(`${m[1].toUpperCase()} ${m[2]} has no role list.`);
  }
  return p;
};
export const unguardedWrites = (src: string): string[] =>
  [
    ...src.matchAll(
      /\b(\w+)\.(post|put|patch|delete)\(\s*"([^"]+)"\s*,\s*(?!requireAuth|auth|requireRole)(?:async\s*)?\(/g,
    ),
  ].map((m) => `${m[2].toUpperCase()} ${m[3]}`);
export const rateLimitedPaths = ["/auth/login", "/auth/forgot-password"];
export const passwordPolicyProblem = (p: string): string | null =>
  p.length < 10
    ? "At least 10 characters."
    : !/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p)
      ? "Use upper case, lower case and a digit."
      : /password|123456|qwerty/i.test(p)
        ? "Too easy to guess."
        : null;

/* ---------- TST022 / TST037 backup and disaster recovery ---------- */
export type TableCount = Record<string, number>;
export function compareRestore(
  src: TableCount,
  restored: TableCount,
): {
  ok: boolean;
  missing: string[];
  mismatched: { table: string; source: number; restored: number }[];
  extra: string[];
} {
  const missing = Object.keys(src).filter((t) => !(t in restored));
  const mismatched = Object.keys(src)
    .filter((t) => t in restored && src[t] !== restored[t])
    .map((table) => ({ table, source: src[table], restored: restored[table] }));
  const extra = Object.keys(restored).filter((t) => !(t in src));
  return { ok: !missing.length && !mismatched.length, missing, mismatched, extra };
}
export const backupAgeProblem = (lastAt: Date | null, now: Date, maxHours = 26): string | null =>
  !lastAt
    ? "No backup has ever been recorded."
    : (now.getTime() - lastAt.getTime()) / 3_600_000 > maxHours
      ? `The last backup is ${Math.round((now.getTime() - lastAt.getTime()) / 3_600_000)} hours old; the limit is ${maxHours}.`
      : null;
export const DR_REQUIREMENTS = [
  { key: "rpo", re: /\bRPO\b|recovery point/i, label: "A recovery point objective (RPO)" },
  { key: "rto", re: /\bRTO\b|recovery time/i, label: "A recovery time objective (RTO)" },
  { key: "backup", re: /backup/i, label: "How backups are taken" },
  { key: "restore", re: /restore|pg_restore/i, label: "How a restore is done" },
  {
    key: "offsite",
    re: /off-?site|copy .*off the server|off the server/i,
    label: "Where backup copies are kept off the server",
  },
  { key: "contacts", re: /contact|on-?call|escalat/i, label: "Who to call" },
  {
    key: "drill",
    re: /drill|test .*restore|restore .*test|once a term/i,
    label: "How often recovery is practised",
  },
  {
    key: "integrations",
    re: /replay|dead letter|integration/i,
    label: "How integrations catch up after a restore",
  },
] as const;
export const drPlanProblems = (docs: string): string[] =>
  DR_REQUIREMENTS.filter((r) => !r.re.test(docs)).map((r) => `${r.label} is not described.`);
export const drDrillProblem = (
  d: { startedAt: Date; restoredAt: Date; dataLossMinutes: number },
  rtoMinutes = 240,
  rpoMinutes = 1440,
): string[] => {
  const p: string[] = [];
  const took = (d.restoredAt.getTime() - d.startedAt.getTime()) / 60_000;
  if (took < 0) p.push("The restore finished before it started.");
  if (took > rtoMinutes)
    p.push(`Recovery took ${Math.round(took)} minutes; the objective is ${rtoMinutes}.`);
  if (d.dataLossMinutes > rpoMinutes)
    p.push(`${d.dataLossMinutes} minutes of data were lost; the objective is ${rpoMinutes}.`);
  return p;
};

/* ---------- TST038 performance regression ---------- */
export type Baseline = Record<string, number>;
export const regression = (
  name: string,
  ms: number,
  base: Baseline,
  tolerance = 2.5,
): string | null => {
  const b = base[name];
  if (b == null) return `No baseline for ${name}; record one.`;
  return ms > Math.max(b * tolerance, b + 5)
    ? `${name} took ${Math.round(ms * 10) / 10} ms against a baseline of ${b} ms.`
    : null;
};
export const timeIt = (fn: () => unknown, runs = 5): number => {
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const s = performance.now();
    fn();
    t.push(performance.now() - s);
  }
  t.sort((a, b) => a - b);
  return Math.round(t[Math.floor(t.length / 2)] * 100) / 100;
};

/* ---------- TST039 user acceptance ---------- */
export type UatScenario = {
  id: string;
  role: string;
  title: string;
  steps: string[];
  expected: string;
  route?: string;
  feature?: string;
};
export const UAT_ROLES = [
  "STUDENT",
  "TRAINER",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
] as const;
export function uatProblems(s: UatScenario[]): string[] {
  const p: string[] = [];
  const ids = new Set<string>();
  for (const x of s) {
    if (ids.has(x.id)) p.push(`${x.id}: duplicate id.`);
    ids.add(x.id);
    if (!(UAT_ROLES as readonly string[]).includes(x.role))
      p.push(`${x.id}: unknown role ${x.role}.`);
    if (x.steps.length < 2) p.push(`${x.id}: needs at least two steps.`);
    if (!x.expected || x.expected.length < 10) p.push(`${x.id}: say what the tester should see.`);
  }
  for (const r of UAT_ROLES) if (!s.some((x) => x.role === r)) p.push(`No scenario for ${r}.`);
  return p;
}
export type UatResult = {
  scenarioId: string;
  testerId: string;
  outcome: "pass" | "fail" | "blocked";
  note?: string;
};
export function uatSummary(scenarios: UatScenario[], results: UatResult[]) {
  const last = new Map<string, UatResult>();
  for (const r of results) last.set(r.scenarioId, r);
  const rows = scenarios.map((s) => ({
    id: s.id,
    role: s.role,
    outcome: last.get(s.id)?.outcome ?? "not_run",
  }));
  const pass = rows.filter((r) => r.outcome === "pass").length;
  return {
    total: rows.length,
    pass,
    fail: rows.filter((r) => r.outcome === "fail").length,
    blocked: rows.filter((r) => r.outcome === "blocked").length,
    notRun: rows.filter((r) => r.outcome === "not_run").length,
    signOff: rows.length > 0 && pass === rows.length,
    byRole: UAT_ROLES.map((r) => ({
      role: r,
      pass: rows.filter((x) => x.role === r && x.outcome === "pass").length,
      total: rows.filter((x) => x.role === r).length,
    })),
  };
}
export const uatResultProblem = (r: UatResult): string | null =>
  !["pass", "fail", "blocked"].includes(r.outcome)
    ? "Outcome must be pass, fail or blocked."
    : r.outcome !== "pass" && (!r.note || r.note.trim().length < 10)
      ? "Say what went wrong (at least 10 characters)."
      : null;

/* ---------- TST019 provider failure ---------- */
export type FakeProvider = {
  name: string;
  behaviour: "ok" | "timeout" | "error500" | "rate_limit" | "garbage" | "empty";
};
export const classifyFailure = (
  b: FakeProvider["behaviour"],
): { reason: string; failover: boolean; retryable: boolean } =>
  b === "timeout"
    ? { reason: "timeout", failover: true, retryable: true }
    : b === "error500"
      ? { reason: "provider_error", failover: true, retryable: true }
      : b === "rate_limit"
        ? { reason: "rate_limited", failover: true, retryable: false }
        : b === "garbage" || b === "empty"
          ? { reason: "bad_output", failover: true, retryable: false }
          : { reason: "ok", failover: false, retryable: false };
/** Walks the providers in order the way the gateway does; returns who answered and who failed on the way. */
export function simulateFailover(order: FakeProvider[]): {
  answeredBy: string | null;
  failed: { name: string; reason: string }[];
  fallbackUsed: boolean;
} {
  const failed: { name: string; reason: string }[] = [];
  for (const p of order) {
    if (p.behaviour === "ok") return { answeredBy: p.name, failed, fallbackUsed: false };
    failed.push({ name: p.name, reason: classifyFailure(p.behaviour).reason });
  }
  return { answeredBy: null, failed, fallbackUsed: true };
}
export const FALLBACK_MESSAGE_OK = (m: string) =>
  m.length >= 20 && m.length <= 300 && !/stack|undefined|null|TypeError|api[_-]?key|sk-/i.test(m);
