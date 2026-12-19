// A41 PORT — pure rules for the student portfolio: sections, tags, outcome mapping, versions, feedback, visibility, sharing tokens, completion, templates, archive snapshots and the export table.
import { createHash, randomBytes } from "node:crypto";
import type { ReportTable } from "./a40-rpt-rules.js";
const day = 86_400_000;
export const sectionProblem = (title: string, existing: number) =>
  title.trim().length < 3 || title.trim().length > 80
    ? "Section title: 3 to 80 characters."
    : existing >= 12
      ? "A course portfolio can have at most 12 sections."
      : null;
export const normTag = (t: string) =>
  t
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 30);
export const tagProblem = (tags: string[], existing: string[]) => {
  const n = tags.map(normTag).filter(Boolean);
  if (!n.length) return "Give at least one tag (letters and numbers).";
  if (n.some((t) => t.length < 2)) return "A tag is at least 2 characters.";
  if (new Set([...existing, ...n]).size > 8) return "An item can have at most 8 tags.";
  return null;
};
export const mapProblem = (note: string | undefined) =>
  note && note.length > 500 ? "Keep the note under 500 characters." : null;
export const TRACKED = ["title", "description", "linkUrl", "fileAssetIds"] as const;
export const changedFields = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  TRACKED.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
export const diffVersions = (older: Record<string, unknown>, newer: Record<string, unknown>) =>
  changedFields(older, newer).map((field) => ({
    field,
    from: older[field] ?? null,
    to: newer[field] ?? null,
  }));
export const FEEDBACK_KINDS = ["trainer", "assessor"] as const;
export const VERDICTS: Record<string, string[]> = {
  trainer: ["praise", "suggestion", "needs_work"],
  assessor: ["competent", "not_yet_competent", "more_evidence_needed"],
};
export const feedbackProblem = (kind: string, body: string, verdict?: string | null) =>
  !(FEEDBACK_KINDS as readonly string[]).includes(kind)
    ? "Unknown feedback type."
    : body.trim().length < 10
      ? "Write feedback of at least 10 characters."
      : body.length > 3000
        ? "Keep feedback under 3000 characters."
        : verdict && !VERDICTS[kind].includes(verdict)
          ? `Verdict for ${kind} feedback: ${VERDICTS[kind].join(", ")}.`
          : null;
export const LEVELS = ["private", "reviewers", "course", "institution"] as const;
export const levelProblem = (l: string) =>
  (LEVELS as readonly string[]).includes(l) ? null : `Visibility: ${LEVELS.join(", ")}.`;
export type ViewFacts = {
  level: string;
  isOwner: boolean;
  isReviewer: boolean;
  sharedWithMe: boolean;
  isClassmate: boolean;
  isStaffOversight: boolean;
};
export const canViewItem = (f: ViewFacts) =>
  f.isOwner ||
  f.sharedWithMe ||
  (f.level === "reviewers" && f.isReviewer) ||
  (f.level === "course" && (f.isReviewer || f.isClassmate)) ||
  f.level === "institution" ||
  (f.isStaffOversight && f.isReviewer);
export const SHARE_MAX_DAYS = 30;
export const newToken = () => {
  const raw = randomBytes(24).toString("base64url");
  return { raw, hash: hashToken(raw) };
};
export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const shareProblem = (o: {
  expiresInDays: number;
  itemCount: number;
  reviewerIsStaff: boolean;
}) =>
  !o.reviewerIsStaff
    ? "Share only with a teaching or assessing staff member."
    : !Number.isInteger(o.expiresInDays) || o.expiresInDays < 1 || o.expiresInDays > SHARE_MAX_DAYS
      ? `Share for 1 to ${SHARE_MAX_DAYS} days.`
      : o.itemCount < 1
        ? "Choose at least one item to share."
        : null;
export const shareState = (s: { expiresAt: Date; revokedAt: Date | null }, now: Date) =>
  s.revokedAt ? "revoked" : s.expiresAt <= now ? "expired" : "active";
export type TemplateSection = { title: string; minItems: number; description?: string };
export const templateProblem = (name: string, sections: TemplateSection[]) => {
  if (name.trim().length < 3) return "Name the template.";
  if (sections.length < 1 || sections.length > 12) return "A template has 1 to 12 sections.";
  const t = new Set<string>();
  for (const s of sections) {
    if (s.title.trim().length < 3) return "Every section needs a title.";
    if (t.has(s.title.trim().toLowerCase())) return `Section "${s.title}" appears twice.`;
    t.add(s.title.trim().toLowerCase());
    if (!Number.isInteger(s.minItems) || s.minItems < 1 || s.minItems > 20)
      return `Section "${s.title}": 1 to 20 items required.`;
  }
  return null;
};
export const DEFAULT_TEMPLATE: TemplateSection[] = [
  { title: "Evidence of practical work", minItems: 2 },
  { title: "Reflections", minItems: 1 },
  { title: "Feedback and growth", minItems: 1 },
];
export type Completion = {
  sections: { title: string; have: number; need: number; approved: number; done: boolean }[];
  sectionsDonePct: number;
  approvedPct: number;
  outcomesCoveredPct: number | null;
  overallPct: number;
  missing: string[];
};
export function completion(o: {
  template: TemplateSection[];
  sections: { title: string; items: { reviewStatus: string }[] }[];
  outcomesTotal: number;
  outcomesCovered: number;
}): Completion {
  const byTitle = new Map(o.sections.map((s) => [s.title.trim().toLowerCase(), s]));
  const rows = o.template.map((t) => {
    const s = byTitle.get(t.title.trim().toLowerCase()),
      have = s?.items.length ?? 0,
      approved = s?.items.filter((i) => i.reviewStatus === "approved").length ?? 0;
    return { title: t.title, have, need: t.minItems, approved, done: have >= t.minItems };
  });
  const needTotal = rows.reduce((n, r) => n + r.need, 0),
    approvedTotal = rows.reduce((n, r) => n + Math.min(r.approved, r.need), 0),
    sectionsDonePct = rows.length
      ? Math.round((rows.filter((r) => r.done).length / rows.length) * 1000) / 10
      : 0,
    approvedPct = needTotal ? Math.round((approvedTotal / needTotal) * 1000) / 10 : 0,
    outcomesPct = o.outcomesTotal
      ? Math.round((o.outcomesCovered / o.outcomesTotal) * 1000) / 10
      : null;
  const overall =
    Math.round(
      (sectionsDonePct * 0.4 + approvedPct * 0.4 + (outcomesPct ?? sectionsDonePct) * 0.2) * 10,
    ) / 10;
  return {
    sections: rows,
    sectionsDonePct,
    approvedPct,
    outcomesCoveredPct: outcomesPct,
    overallPct: overall,
    missing: rows.filter((r) => !r.done).map((r) => `${r.title}: ${r.need - r.have} more item(s)`),
  };
}
export const archiveProblem = (reason: string, existing: number) =>
  reason.trim().length < 5
    ? "Say why you are archiving (at least 5 characters)."
    : existing >= 50
      ? "Too many archives for this learner."
      : null;
export const archivable = (e: { status: string; createdAt: Date }, months: number, now: Date) =>
  e.status === "completed" && now.getTime() - e.createdAt.getTime() > months * 30 * day;
export const VIA = ["owner", "share", "staff", "export"] as const;
export function exportTable(
  rows: {
    title: string;
    category: string;
    section: string;
    status: string;
    tags: string[];
    outcomes: string[];
    feedback: number;
    added: Date;
  }[],
  owner: string,
  now: Date,
): ReportTable {
  return {
    key: "portfolio-export",
    title: `Portfolio of ${owner}`,
    generatedAt: now,
    columns: [
      ["title", "Item"],
      ["section", "Section"],
      ["category", "Category"],
      ["status", "Review status"],
      ["tags", "Tags"],
      ["outcomes", "Outcomes evidenced"],
      ["feedback", "Feedback"],
      ["added", "Added"],
    ].map(([key, label]) => ({ key, label })),
    rows: rows.map((r) => ({
      ...r,
      tags: r.tags.join(", "),
      outcomes: r.outcomes.join(", "),
      added: r.added.toISOString().slice(0, 10),
    })),
    note: `${rows.length} item(s), exported ${now.toISOString().slice(0, 10)}`,
  };
}
