// A44 DEV003 — API authentication testing: audits the OpenAPI contract for routes that are open without being on the public list, and probes a running API (no token, bad token) expecting 401.
import { opsOf, authFindings, pathToUrl, judgeProbe, type ProbeResult } from "./a44-dev-rules.js";
import { readRel, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { fail, mustBeDev, bounded, type Actor } from "./a44-kit.js";

export const loadSpec = () => {
  const t = readRel("contracts/openapi.json") ?? readRel("docs/openapi.json");
  return t ? JSON.parse(t) : null;
};
export async function audit(actor: Actor) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return { available: false, note: NOT_DEPLOYED };
  const ops = opsOf(spec);
  const f = authFindings(ops);
  return {
    available: true,
    operations: ops.length,
    secured: ops.filter((o) => o.security.length).length,
    open: ops.filter((o) => !o.security.length).length,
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
/** Calls GET routes without a token and with a garbage token. Safe: only GET, never sends a body. */
export async function probe(
  actor: Actor,
  baseUrl: string,
  o: { limit?: number; fetcher?: Fetcher } = {},
) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return fail(503, NOT_DEPLOYED);
  if (
    !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9.-]+\.(local|test|internal))(:\d+)?(\/|$)/i.test(
      baseUrl,
    ) &&
    !process.env.ALLOW_REMOTE_PROBE
  )
    fail(400, "Probing is limited to local or internal hosts. Set ALLOW_REMOTE_PROBE to override.");
  const f: Fetcher = o.fetcher ?? ((u, i) => fetch(u, i as never));
  const ops = opsOf(spec)
    .filter((x) => x.method === "GET" && x.security.length && !/\{.+\}/.test(x.path))
    .slice(0, bounded(o.limit, 40, 1, 200));
  const res: ProbeResult[] = [];
  for (const op of ops)
    for (const [label, headers] of [
      ["no token", {}],
      ["bad token", { Authorization: "Bearer not.a.valid.token" }],
    ] as const) {
      let got: number | null = null;
      try {
        got = (
          await f(baseUrl.replace(/\/$/, "") + pathToUrl(op.path), {
            method: "GET",
            headers: { ...headers },
          })
        ).status;
      } catch {
        got = null;
      }
      res.push(judgeProbe(`${label}: GET ${op.path}`, [401], got));
    }
  const failed = res.filter((r) => !r.ok);
  return {
    probed: ops.length,
    checks: res.length,
    failed: failed.length,
    passes: failed.length === 0,
    failures: failed.slice(0, 50),
  };
}
