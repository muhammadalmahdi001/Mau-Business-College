// A44 DEV004 — API authorization testing: audits which routes rely on a role guard, flags sensitive areas guarded by login only, and runs a role matrix against a running API expecting 403 for the wrong role.
import {
  opsOf,
  authorizationFindings,
  authzMatrix,
  pathToUrl,
  judgeProbe,
  SENSITIVE_PATH,
  type ProbeResult,
} from "./a44-dev-rules.js";
import { NOT_DEPLOYED } from "./a44-dev-fs.js";
import { loadSpec } from "./api-authentication-testing-service.js";
import { fail, mustBeDev, bounded, type Actor } from "./a44-kit.js";

export async function audit(actor: Actor) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return { available: false, note: NOT_DEPLOYED };
  const ops = opsOf(spec);
  const f = authorizationFindings(ops);
  return {
    available: true,
    operations: ops.length,
    guards: authzMatrix(ops),
    sensitiveRoutes: ops.filter((o) => SENSITIVE_PATH.test(o.path)).length,
    findings: f.length,
    high: f.filter((x) => x.severity === "high").length,
    passes: f.every((x) => x.severity !== "high"),
    list: f.slice(0, 200),
  };
}
type Fetcher = (
  url: string,
  init: { method: string; headers: Record<string, string> },
) => Promise<{ status: number }>;
/** `tokens` maps a role name to a real bearer token for that role (a learner token must be refused on admin routes). */
export async function roleMatrix(
  actor: Actor,
  baseUrl: string,
  tokens: Record<string, string>,
  o: { limit?: number; fetcher?: Fetcher } = {},
) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return fail(503, NOT_DEPLOYED);
  if (!tokens.STUDENT) fail(400, "Give at least a STUDENT token.");
  if (
    !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9.-]+\.(local|test|internal))(:\d+)?(\/|$)/i.test(
      baseUrl,
    ) &&
    !process.env.ALLOW_REMOTE_PROBE
  )
    fail(400, "Probing is limited to local or internal hosts.");
  const f: Fetcher = o.fetcher ?? ((u, i) => fetch(u, i as never));
  const ops = opsOf(spec)
    .filter(
      (x) =>
        x.method === "GET" &&
        x.guard === "role" &&
        /\/(admin|finance|audit|security|users)/i.test(x.path) &&
        !/\{.+\}/.test(x.path),
    )
    .slice(0, bounded(o.limit, 30, 1, 100));
  const res: ProbeResult[] = [];
  for (const op of ops) {
    let got: number | null = null;
    try {
      got = (
        await f(baseUrl.replace(/\/$/, "") + pathToUrl(op.path), {
          method: "GET",
          headers: { Authorization: `Bearer ${tokens.STUDENT}` },
        })
      ).status;
    } catch {
      got = null;
    }
    res.push(judgeProbe(`STUDENT: GET ${op.path}`, [403], got));
  }
  const failed = res.filter((r) => !r.ok);
  return {
    checks: res.length,
    failed: failed.length,
    passes: failed.length === 0,
    failures: failed.slice(0, 50),
  };
}
