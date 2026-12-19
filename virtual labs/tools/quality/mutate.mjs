#!/usr/bin/env node
// INT-187 (PRD-VER-10): mutation-style negative testing. For each security rule below, a COPY of the code is deliberately broken (the rule
// removed or inverted), the fast security suites are run against the broken copy, and the mutation counts as KILLED only if at least one
// test fails (or hangs). A SURVIVOR means a rule can be removed without any test noticing: that is a gap in the tests, and the tool exits 1.
// The real tree is never touched. node tools/quality/mutate.mjs [--only M07,M12] [--jobs 3]
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  existsSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MUTATIONS = [
  [
    "M01",
    "event signature check removed",
    "shared/utilities/sig.mjs",
    "if (!signature || !safeEq(hmacHex(secret, `${timestamp}.${body}`), signature))",
    "if (false)",
  ],
  [
    "M02",
    "replay window (timestamp) check removed",
    "shared/utilities/sig.mjs",
    "if (Math.abs(now / 1000 - Number(timestamp)) > windowSec)",
    "if (false)",
  ],
  [
    "M03",
    "replay (nonce) detection removed",
    "integration/event-bus/bus.mjs",
    "if (this.s.get('SELECT 1 AS x FROM nonces WHERE nonce=?', sigKey))",
    "if (false)",
  ],
  [
    "M04",
    "labs may issue official results",
    "integration/data-exchange/exchange.mjs",
    "if (data.official && source !== 'portal')",
    "if (false)",
  ],
  [
    "M05",
    "portal results may be unofficial",
    "integration/data-exchange/exchange.mjs",
    "if (!data.official && source === 'portal')",
    "if (false)",
  ],
  [
    "M06",
    "source authority matrix ignored",
    "integration/data-exchange/exchange.mjs",
    "if (!SOURCE_MATRIX[source]?.includes(type))",
    "if (false)",
  ],
  [
    "M07",
    "cross-institution exchange allowed",
    "integration/data-exchange/exchange.mjs",
    "if (id.institution_code !== inst)",
    "if (false)",
  ],
  [
    "M08",
    "a learner may assess themselves",
    "integration/data-exchange/exchange.mjs",
    "if (data.assessor_unified_id === data.unified_id)",
    "if (false)",
  ],
  [
    "M09",
    "non-assessors may decide competence",
    "integration/data-exchange/exchange.mjs",
    "if (!ASSESSOR_ROLES.has(a.role) || a.account_status",
    "if (false && a.account_status",
  ],
  [
    "M10",
    "source address allow-list not enforced",
    "integration/gateway/gateway.mjs",
    "abuse.assertSourceAllowed(source, clientIp(req));",
    "void 0;",
  ],
  [
    "M11",
    "CIDR matching accepts everything",
    "integration/security/abuse.mjs",
    "(a & mask) >>> 0 === (b & mask) >>> 0",
    "true",
  ],
  [
    "M12",
    "size classes disabled",
    "integration/gateway/gateway.mjs",
    "req.maxBytes = abuse.maxBytes(path, m);",
    "req.maxBytes = 0;",
  ],
  [
    "M13",
    "slow-request deadline disabled",
    "integration/gateway/gateway.mjs",
    "cfg.abuse.bodyTimeoutMs); timer.unref?.();",
    "1e9); timer.unref?.();",
  ],
  [
    "M14",
    "per-institution quota disabled",
    "integration/gateway/gateway.mjs",
    "cfg.abuse.institutionIngestPerMin > 0 &&",
    "false &&",
  ],
  [
    "M15",
    "replay store cap removed",
    "integration/event-bus/bus.mjs",
    ".n >= this.cfg.nonceMax) {",
    ".n >= 1e15) {",
  ],
  [
    "M16",
    "step-up grant not bound to the administrator",
    "integration/security/stepup.mjs",
    "return c.u === unifiedId &&",
    "return true &&",
  ],
  [
    "M17",
    "step-up grant never expires",
    "integration/security/stepup.mjs",
    "Number.isFinite(c.exp) && c.exp > Math.floor(this.now() / 1000)",
    "true",
  ],
  [
    "M18",
    "shared rate limiter never limits",
    "integration/security/ratestore.mjs",
    "return n.n <= this.limit ?",
    "return true ?",
  ],
  [
    "M19",
    "reload accepts an invalid configuration",
    "integration/ops/reload.mjs",
    "if (problems.length) throw new HttpError(422,",
    "if (false) throw new HttpError(422,",
  ],
  [
    "M20",
    "OIDC nonce not checked",
    "integration/portal/oidc.mjs",
    "if (!nonce || claims.nonce !== nonce) bad('nonce mismatch');",
    "",
  ],
  [
    "M21",
    "OIDC algorithm allow-list removed",
    "integration/portal/oidc.mjs",
    "if (!ALGS.has(header.alg)) bad(",
    "if (false) bad(",
  ],
  [
    "M22",
    "OIDC signature not verified",
    "integration/portal/oidc.mjs",
    "if (!ok) bad('signature invalid');",
    "",
  ],
  [
    "M23",
    "OIDC audience not checked",
    "integration/portal/oidc.mjs",
    "if (!aud.includes(clientId)) bad('wrong audience');",
    "",
  ],
  [
    "M24",
    "deep links accept any VTL service text",
    "integration/links/links.mjs",
    "if (!VTL_SERVICE.test(String(service)))",
    "if (false)",
  ],
  [
    "M25",
    "a learner sees everyone's records in the dashboard",
    "integration/dashboard/dashboard.mjs",
    "list(store, p, kind, { unified_id: p.unified_id, limit })",
    "list(store, p, kind, { limit })",
  ],
  [
    "M26",
    "audit export row hashes not verified",
    "integration/governance/auditexport.mjs",
    "if (rowHash(r) !== r.hash)",
    "if (false)",
  ],
  [
    "M27",
    "erasure leaves notification text",
    "integration/governance/subject.mjs",
    "d.title = '[erased]'; delete d.body; delete d.link;",
    "",
  ],
  [
    "M28",
    "log scrubber disabled",
    "shared/utilities/scrub.mjs",
    "export const scrubString = (s) => PATTERNS.reduce((t, [re, to]) => t.replace(re, to), String(s));",
    "export const scrubString = (s) => String(s);",
  ],
  [
    "M29",
    "portal role map accepts any role",
    "integration/authentication/role-table.mjs",
    "if (!VBL_ROLE_SET.has(v)) throw new Error(",
    "if (false) throw new Error(",
  ],
  [
    "M30",
    "unknown identities accepted in events",
    "integration/data-exchange/exchange.mjs",
    "if (!id) throw new HttpError(422, `unknown identity",
    "if (false) throw new HttpError(422, `unknown identity",
  ],
];
const SUITES = [
  "tests/unit/batch2-units.test.mjs",
  "tests/unit/batch2-ops.test.mjs",
  "tests/security/batch2-rules.test.mjs",
  "tests/integration/batch2-protect.test.mjs",
];
function scratch() {
  const d = mkdtempSync(join(tmpdir(), "mut-"));
  for (const f of [
    "integration",
    "shared",
    "launcher",
    "tools",
    "tests/helpers",
    "tests/unit",
    "tests/security",
    "tests/integration",
    "package.json",
    "documentation/feature-inventory",
  ]) {
    const dst = join(d, f);
    cpSync(join(ROOT, f), dst, { recursive: true, filter: (s) => !s.includes("node_modules") });
  }
  for (const l of ["vbl", "vtl"]) symlinkSync(join(ROOT, l), join(d, l));
  return d;
}
const runTests = (cwd) =>
  new Promise((ok) => {
    const p = spawn(process.execPath, ["--test", "--test-timeout=25000", ...SUITES], {
      cwd,
      env: { ...process.env, MAU_LOG_QUIET: "1", NODE_NO_WARNINGS: "1" },
    });
    let out = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (out += c));
    const t = setTimeout(() => p.kill("SIGKILL"), 170000);
    p.on("exit", (code) => {
      clearTimeout(t);
      ok({ code, out });
    });
  });
export async function mutate(list = MUTATIONS, jobs = 3) {
  const results = [],
    queue = list.slice();
  const base = scratch();
  try {
    const b = await runTests(base);
    if (b.code !== 0)
      throw new Error("the unmutated copy does not pass its own tests; fix that first");
  } finally {
    /* keep base only for the check */ rmSync(base, { recursive: true, force: true });
  }
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (queue.length) {
        const [id, what, file, find, replace] = queue.shift(),
          d = scratch();
        try {
          const f = join(d, file),
            txt = readFileSync(f, "utf8");
          if (txt.split(find).length !== 2) {
            results.push({
              id,
              what,
              status: "INVALID",
              note: `pattern found ${txt.split(find).length - 1} times in ${file}`,
            });
            continue;
          }
          writeFileSync(f, txt.replace(find, replace));
          const r = await runTests(d);
          results.push({
            id,
            what,
            file,
            status: r.code === 0 ? "SURVIVED" : "killed",
            failing: (r.out.match(/^not ok \d+ - (.+)$/gm) || [])
              .slice(0, 2)
              .map((x) => x.replace(/^not ok \d+ - /, "").slice(0, 90)),
          });
        } finally {
          rmSync(d, { recursive: true, force: true });
        }
      }
    }),
  );
  return results.sort((a, b) => a.id.localeCompare(b.id));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2),
    only = a.includes("--only") ? a[a.indexOf("--only") + 1].split(",") : null,
    jobs = a.includes("--jobs") ? +a[a.indexOf("--jobs") + 1] : 3,
    list = only ? MUTATIONS.filter((m) => only.includes(m[0])) : MUTATIONS;
  const r = await mutate(list, jobs);
  for (const x of r)
    console.log(
      `${x.status.padEnd(9)} ${x.id} ${x.what}${x.failing?.length ? "  <- " + x.failing[0] : ""}${x.note ? "  " + x.note : ""}`,
    );
  const bad = r.filter((x) => x.status !== "killed");
  console.log(`mutation test: ${r.length - bad.length}/${r.length} mutations killed`);
  writeFileSync(
    join(ROOT, "tests/results/mutation-report.json"),
    JSON.stringify(
      { at: new Date().toISOString(), killed: r.length - bad.length, total: r.length, results: r },
      null,
      2,
    ),
  );
  process.exit(bad.length ? 1 : 0);
}
