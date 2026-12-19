// B7 QMS-033 evidence register: classification visibility, approval flow, hash sealing, coverage. Pure (hash helper uses node:crypto).
import { createHash } from "node:crypto";

export const CLASSES = [
  { id: "public", label: "Public", roles: "everyone with portal access" },
  { id: "internal", label: "Internal", roles: "all staff" },
  { id: "confidential", label: "Confidential", roles: "quality, senior management, auditors" },
  { id: "restricted", label: "Restricted", roles: "owner, quality officer, principal" },
] as const;
export const SOURCES = [
  { id: "system", label: "A report from this system" },
  { id: "upload", label: "A file I am attaching" },
  { id: "link", label: "A web link" },
  { id: "external", label: "Held outside the system (say where)" },
] as const;
export const STANDARDS = [
  "TVETA standards",
  "TVETS 05:2023",
  "ISO 21001",
  "ISO 9001",
  "CDACC accreditation",
  "KNQA",
  "Data Protection Act 2019",
] as const;
export const MAX_BYTES = 2_000_000;

export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export function decode(b64: string): Buffer | null {
  if (!/^[A-Za-z0-9+/=\s]*$/.test(b64)) return null;
  const buf = Buffer.from(b64, "base64");
  return buf.length ? buf : null;
}
const WIDE = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"];
const MID = [...WIDE, "AUDITOR", "REGISTRAR", "BOARD_MEMBER", "REGULATORY_INSPECTOR"];
export function canSee(cls: string, role: string, isOwner: boolean) {
  if (isOwner) return true;
  if (cls === "public" || cls === "internal") return true;
  if (cls === "confidential") return MID.includes(role);
  return WIDE.includes(role);
}
export type Draft = {
  title: string;
  source: string;
  sourceRef: string | null;
  evidenceDate: Date;
  classification: string;
  standardRefs: string[];
  retainUntil: Date | null;
};
export function problem(d: Draft, now: Date): string | null {
  if (d.title.trim().length < 8) return "Give the evidence a title of at least 8 characters.";
  if (!SOURCES.some((s) => s.id === d.source)) return "Say where the evidence comes from.";
  if (d.source !== "upload" && (d.sourceRef ?? "").trim().length < 5)
    return "Say where to find it (a link, report name or location).";
  if (d.source === "link" && !/^https?:\/\//i.test(d.sourceRef ?? ""))
    return "A web link must start with http:// or https://.";
  if (!CLASSES.some((c) => c.id === d.classification)) return "Choose the classification.";
  if (d.evidenceDate.getTime() > now.getTime() + 86_400_000)
    return "The evidence date cannot be in the future.";
  if (d.standardRefs.length < 1) return "Tie the evidence to at least one standard or requirement.";
  if (d.retainUntil && d.retainUntil.getTime() < d.evidenceDate.getTime())
    return "Retention cannot end before the evidence date.";
  return null;
}
/** Allowed moves between approval states. */
export const FLOW: Record<string, string[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected"],
  rejected: ["submitted"],
  approved: ["superseded"],
  superseded: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
export function approveProblem(ownerId: string, approverId: string, cls: string, role: string) {
  if (ownerId === approverId) return "The owner cannot approve their own evidence.";
  if (cls === "restricted" && !["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(role))
    return "Restricted evidence is approved by the Principal or Deputy Principal.";
  return null;
}
export function coverage(rows: { standardRefs: string[]; approvalStatus: string }[]) {
  const out = new Map<string, { approved: number; waiting: number }>();
  for (const s of STANDARDS) out.set(s, { approved: 0, waiting: 0 });
  for (const r of rows)
    for (const s of r.standardRefs) {
      const c = out.get(s) ?? { approved: 0, waiting: 0 };
      if (r.approvalStatus === "approved") c.approved++;
      else if (r.approvalStatus === "submitted" || r.approvalStatus === "draft") c.waiting++;
      out.set(s, c);
    }
  return [...out].map(([standard, v]) => ({ standard, ...v }));
}
export const stale = (evidenceDate: Date, now: Date, months = 24) =>
  now.getTime() - evidenceDate.getTime() > months * 30.4 * 86_400_000;
