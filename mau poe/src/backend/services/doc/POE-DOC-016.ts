import { defineService, needRt } from "../../core/service";
import { loadIntegration, callIntegration } from "../../runtime/integration";
import { sourceFiles, table, type SrcFile } from "../../core/srcscan";

type In =
  | { op: "scan"; files?: SrcFile[] }
  | { op: "status"; files?: SrcFile[] }
  | { op: "verify"; files?: SrcFile[]; healthPath?: string; only?: string[] }
  | { op: "document"; files?: SrcFile[] };
const IGN = /\/(tst|doc)\/|runtime\/(scratch|integration)\.ts$|srcscan\.ts$/;
/** Which integration names the code calls, and from which service codes. Read from the source, so the list cannot drift from the software. */
export function scanIntegrations(files: SrcFile[]): Array<{ name: string; services: string[] }> {
  const m = new Map<string, Set<string>>();
  for (const f of files) {
    if (IGN.test(f.path)) continue;
    const code = /(POE-[A-Z]+-\d{3})/.exec(f.path)?.[1] ?? f.path;
    for (const x of f.text.matchAll(
      /(?:loadIntegration|callIntegration(?:Raw)?)(?:<[^()]*?>)?\(\s*rt\s*,\s*'([a-z_]+)'/g,
    )) {
      (m.get(x[1]) ?? m.set(x[1], new Set()).get(x[1])!).add(code);
    }
  }
  return [...m]
    .map(([name, s]) => ({ name, services: [...s].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/**
 * Integration dependencies: what the subsystem needs from the host portal. `scan` lists them from the code, `status` adds whether each is
 * configured here and with which host and credential, `verify` really calls each configured one (read-only GET) and reports the answer, and
 * `document` produces the Markdown. A dependency that is not configured is reported as such, never as working.
 */
export default defineService<In, Record<string, unknown>>(
  {
    code: "POE-DOC-016",
    name: "Document integration dependencies",
    roles: ["system_admin", "institution_admin", "qa_officer", "auditor"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const deps = scanIntegrations(sourceFiles(i.files));
    const state = (name: string) => {
      try {
        const c = loadIntegration(rt, name);
        let host = c.baseUrl;
        try {
          host = new URL(c.baseUrl).host;
        } catch {
          /* keep as given */
        }
        return {
          configured: true,
          host,
          auth: c.auth.kind,
          secretName: c.auth.secretName ?? null,
          documentedBy: c.documentedBy ?? null,
        };
      } catch (e) {
        return {
          configured: false,
          reason: (e as Error).message,
          host: null,
          auth: null,
          secretName: null,
          documentedBy: null,
        };
      }
    };
    if (i.op === "scan") return { dependencies: deps };
    const withState = deps.map((d) => ({ ...d, ...state(d.name) }));
    if (i.op === "status")
      return {
        dependencies: withState,
        configured: withState.filter((d) => d.configured).length,
        missing: withState.filter((d) => !d.configured).map((d) => d.name),
      };
    if (i.op === "verify") {
      const out: Array<{
        name: string;
        configured: boolean;
        reachable: boolean | null;
        status?: number;
        ms?: number;
        error?: string;
      }> = [];
      for (const d of withState.filter((x) => !i.only || i.only.includes(x.name))) {
        if (!d.configured) {
          out.push({ name: d.name, configured: false, reachable: null });
          continue;
        }
        const r = await callIntegration(rt, d.name, {
          method: "GET",
          path: i.healthPath ?? "/health",
        }).catch((e: Error) => ({ ok: false, status: 0, ms: 0, error: e.message, body: null }));
        out.push({
          name: d.name,
          configured: true,
          reachable: r.status > 0 && r.status < 500,
          status: r.status,
          ms: r.ms,
          error: r.error,
        });
      }
      return {
        checked: out.length,
        reachable: out.filter((x) => x.reachable).length,
        unreachable: out.filter((x) => x.configured && !x.reachable).map((x) => x.name),
        notConfigured: out.filter((x) => !x.configured).map((x) => x.name),
        results: out,
      };
    }
    return {
      markdown: [
        "# Integration dependencies (POE-DOC-016)",
        "",
        "Everything the subsystem calls on the host portal. Each is configured under `admin.config` as `integration:<name>`; none is needed to run the subsystem on its own.",
        "",
        table(
          ["Integration", "Used by", "Configured here", "Host", "Authentication"],
          withState.map((d) => [
            d.name,
            d.services.join(", "),
            d.configured ? "yes" : "no",
            d.host ?? "-",
            d.auth ?? "-",
          ]),
        ),
      ].join("\n"),
      dependencies: withState,
    };
  },
);
