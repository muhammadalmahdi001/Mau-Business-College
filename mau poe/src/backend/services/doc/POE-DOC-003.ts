import { defineService, ensure, needRt } from "../../core/service";
import { C3 } from "../../runtime/collections";
import { loadRegister } from "../../core/testreport";
import type { SrcFile } from "../../core/srcscan";

export interface Capability {
  id: string;
  area: string;
  host: "present" | "partial" | "absent" | "unknown";
  evidence: string[];
  poeFeatures: string[];
  decision: "reuse-host" | "extend-host" | "use-own" | "undecided";
  note: string;
  recordedBy: string;
  recordedAt: string;
}
/** What to look for in a host repository. Each is a signal in a path or in the text; a finding always carries the files it came from. */
export const PROBES: Array<{
  id: string;
  area: string;
  paths: RegExp;
  text: RegExp;
  poe: string[];
}> = [
  {
    id: "users-roles",
    area: "Users, roles and sign-in",
    paths: /(^|\/)(auth|users?|roles?|permissions?)\b/i,
    text: /\b(passport|jsonwebtoken|bcrypt|hasRole|permission)/,
    poe: ["POE-SEC-022", "POE-SEC-001"],
  },
  {
    id: "gradebook",
    area: "Gradebook",
    paths: /grade(book|s)?\b/i,
    text: /\bgrade(book|_item|item)\b/i,
    poe: ["POE-INT-005", "POE-DEC-013"],
  },
  {
    id: "notifications",
    area: "Notifications",
    paths: /notif|mailer|email/i,
    text: /\b(sendMail|nodemailer|sms|notification)/i,
    poe: ["POE-INT-008", "POE-TST-013"],
  },
  {
    id: "file-storage",
    area: "File storage",
    paths: /(upload|storage|files?)\b/i,
    text: /\b(multer|S3Client|putObject|createWriteStream)/,
    poe: ["POE-STO-001", "POE-SEC-012"],
  },
  {
    id: "complaints",
    area: "Complaints and appeals",
    paths: /complaint|appeal|grievance/i,
    text: /\b(complaint|grievance)\b/i,
    poe: ["POE-APPEAL-014"],
  },
  {
    id: "vbl",
    area: "Virtual Business Lab",
    paths: /(vbl|business-?lab|virtual-?lab)/i,
    text: /\b(virtualBusinessLab|vbl)\b/i,
    poe: ["POE-VBL-001", "POE-TST-012"],
  },
  {
    id: "enrolment",
    area: "Enrolment and cohorts",
    paths: /(enrol|cohort|class(es)?|student)/i,
    text: /\b(enrol(l)?ment|cohort)\b/i,
    poe: ["POE-INT-001"],
  },
  {
    id: "audit",
    area: "Audit logging",
    paths: /audit/i,
    text: /\baudit(Log|_log|Trail)/i,
    poe: ["POE-AUD-001", "POE-ADM-025"],
  },
];
type In =
  | { op: "scan"; files: SrcFile[]; save?: boolean }
  | { op: "decide"; id: string; decision: Capability["decision"]; note?: string }
  | { op: "matrix"; registerCsv?: string };
/**
 * Existing-versus-new gap matrix. The host repository is not in this package, so nothing is guessed: `scan` reads the host files the caller
 * supplies and reports, for each capability, which files show it (present, partial when only the name or only the code is found, absent when
 * nothing is found). With no files the result is `unknown`. A person then records the decision (reuse, extend or use our own); `matrix`
 * joins the stored rows with the real feature register so each row shows the status of the subsystem feature that would stand in.
 */
export default defineService<In, Record<string, unknown>>(
  {
    code: "POE-DOC-003",
    name: "Produce the existing-versus-new gap matrix",
    roles: ["system_admin", "institution_admin", "qa_officer", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (i.op === "scan") {
      ensure(Array.isArray(i.files), "files (path and text of the host repository) are required");
      const at = ctx.now().toISOString();
      const rows = PROBES.map((p) => {
        const byPath = i.files.filter((f) => p.paths.test(f.path)).map((f) => f.path);
        const byText = i.files.filter((f) => p.text.test(f.text)).map((f) => f.path);
        const host: Capability["host"] = !i.files.length
          ? "unknown"
          : byPath.length && byText.length
            ? "present"
            : byPath.length || byText.length
              ? "partial"
              : "absent";
        return {
          id: p.id,
          area: p.area,
          host,
          evidence: [...new Set([...byPath, ...byText])].sort().slice(0, 8),
          poeFeatures: p.poe,
        };
      });
      if (i.save)
        for (const r of rows) {
          const prev = rt.store.get<Capability>(C3.gaps, r.id);
          rt.store.put(C3.gaps, r.id, {
            ...r,
            decision: prev?.decision ?? "undecided",
            note: prev?.note ?? "",
            recordedBy: ctx.actor.id,
            recordedAt: at,
          } satisfies Capability);
        }
      return { scanned: i.files.length, rows };
    }
    if (i.op === "decide") {
      ensure(
        ["reuse-host", "extend-host", "use-own"].includes(i.decision),
        "decision must be reuse-host, extend-host or use-own",
      );
      const c = rt.store.get<Capability>(C3.gaps, i.id);
      ensure(!!c, "scan and save the host repository first");
      ensure(
        !(i.decision === "reuse-host" && c!.host !== "present"),
        `the host shows '${c!.host}' for this capability, so it cannot be reused as it is`,
      );
      rt.store.put(C3.gaps, i.id, {
        ...c!,
        decision: i.decision,
        note: i.note ?? "",
        recordedBy: ctx.actor.id,
        recordedAt: ctx.now().toISOString(),
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "gap.decided",
        entity: "capability",
        entityId: i.id,
        detail: { decision: i.decision },
      } as never);
      return { decided: i.id, decision: i.decision };
    }
    const reg = new Map(loadRegister(i.registerCsv).map((r) => [r.code, r]));
    const rows = rt.store.list<Capability>(C3.gaps).map((v) => v.doc);
    return {
      known: rows.length > 0,
      rows: rows.map((r) => ({
        ...r,
        ownFeatures: r.poeFeatures.map((c) => ({
          code: c,
          status: reg.get(c)?.status ?? "MISSING",
        })),
        gap: r.host === "absent" || r.host === "partial",
      })),
      undecided: rows.filter((r) => r.decision === "undecided").map((r) => r.id),
      message: rows.length
        ? undefined
        : "The host repository has not been scanned, so the matrix is unknown.",
    };
  },
);
