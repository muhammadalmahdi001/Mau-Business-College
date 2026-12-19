// A36 FIL — pure rules for the file library: quotas, scanning, folders, versions, duplicates, search, bulk manifests, retention, archive, approved deletion, recovery, usage reports, integrity, exam-file access, access-log shape. No database here.
import { classifyUpload, sanitizeFilename } from "./media-policy.js";

const DAY = 86_400_000;
export const CATEGORIES = [
  "lecture",
  "reading",
  "assessment",
  "assignment",
  "evidence",
  "admin",
  "exam",
  "other",
] as const;
export const SENSITIVITY = ["normal", "sensitive", "restricted_exam"] as const;
export const MB = 1024 * 1024;
export const RECOVERY_DAYS = 30;
export const EXAM_OFFICE = ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR", "PRINCIPAL"];

/* ---- FIL006/007/008 quotas ---- */
export type QuotaRule = { scope: string; scopeId: string | null; maxMb: number };
export type Usage = { global: number; user: number; course: number | null };
/** Most specific rule wins: a user-specific rule beats the user default; a course rule applies only when the file belongs to a course. */
export function pickRules(rules: QuotaRule[], userId: string, courseId: string | null) {
  const g = rules.find((r) => r.scope === "global") ?? null;
  const u =
    rules.find((r) => r.scope === "user" && r.scopeId === userId) ??
    rules.find((r) => r.scope === "user" && !r.scopeId) ??
    null;
  const c = courseId
    ? (rules.find((r) => r.scope === "course" && r.scopeId === courseId) ?? null)
    : null;
  return { global: g, user: u, course: c };
}
export function quotaProblem(
  rules: QuotaRule[],
  usage: Usage,
  incomingBytes: number,
  userId: string,
  courseId: string | null,
): string | null {
  const p = pickRules(rules, userId, courseId);
  const over = (rule: QuotaRule | null, used: number) =>
    !!rule && used + incomingBytes > rule.maxMb * MB;
  if (over(p.user, usage.user))
    return `This upload would take you past your ${p.user!.maxMb} MB storage allowance (you have used ${(usage.user / MB).toFixed(1)} MB). Remove some files first.`;
  if (over(p.course, usage.course ?? 0))
    return `This course has reached its ${p.course!.maxMb} MB storage allowance (${((usage.course ?? 0) / MB).toFixed(1)} MB used).`;
  if (over(p.global, usage.global))
    return `The college file store is full (${p.global!.maxMb} MB allowance). Ask the ICT office to raise it.`;
  return null;
}
export function quotaRuleProblem(
  scope: string,
  scopeId: string | null,
  maxMb: number,
): string | null {
  if (!["global", "user", "course"].includes(scope)) return "Scope must be global, user or course.";
  if (!Number.isInteger(maxMb) || maxMb < 1 || maxMb > 10_000_000)
    return "The allowance must be a whole number of MB between 1 and 10,000,000.";
  if (scope === "global" && scopeId) return "A global allowance has no target.";
  if (scope === "course" && !scopeId) return "Choose the course this allowance is for.";
  return null;
}
export const quotaStatus = (maxMb: number | null, usedBytes: number) =>
  maxMb == null
    ? { limitMb: null, usedMb: +(usedBytes / MB).toFixed(2), percent: null, level: "unlimited" }
    : (() => {
        const pct = Math.round((usedBytes / (maxMb * MB)) * 100);
        return {
          limitMb: maxMb,
          usedMb: +(usedBytes / MB).toFixed(2),
          percent: pct,
          level: pct >= 100 ? "full" : pct >= 90 ? "critical" : pct >= 75 ? "warning" : "ok",
        };
      })();

/* ---- FIL005 malware scanning (built-in signature engine; clamd adapter lives in clamav-adapter.ts) ---- */
export const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
const RISKY_EXT = [
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".com",
  ".scr",
  ".js",
  ".vbs",
  ".ps1",
  ".jar",
  ".msi",
  ".sh",
  ".apk",
];
export type ScanVerdict = {
  verdict: "clean" | "infected" | "suspicious";
  signature: string | null;
  detail: string | null;
};
export function scanBuffer(head: Buffer, name: string, mime: string): ScanVerdict {
  const text = head.toString("latin1");
  if (text.includes(EICAR))
    return {
      verdict: "infected",
      signature: "EICAR-Test-File",
      detail: "Standard antivirus test string found.",
    };
  const lower = name.toLowerCase();
  const parts = lower.split(".");
  if (parts.length > 2 && RISKY_EXT.includes("." + parts[parts.length - 1]))
    return {
      verdict: "infected",
      signature: "Heuristic.DoubleExtension",
      detail: "A document name that really ends in a program extension.",
    };
  const isPe = head[0] === 0x4d && head[1] === 0x5a;
  const isElf = head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46;
  if ((isPe || isElf) && !/octet-stream|x-msdownload/.test(mime))
    return {
      verdict: "infected",
      signature: isPe ? "Heuristic.WindowsExecutable" : "Heuristic.ElfExecutable",
      detail: "Program code hiding inside a file declared as " + mime + ".",
    };
  if (/<script[\s>]|javascript:/i.test(text.slice(0, 4096)) && /pdf|image|audio|video/.test(mime))
    return {
      verdict: "suspicious",
      signature: "Heuristic.EmbeddedScript",
      detail: "Script text inside a media or PDF file.",
    };
  return { verdict: "clean", signature: null, detail: null };
}
export const blocksUse = (scanStatus: string) => scanStatus === "infected";
export const verdictToStatus = (v: string) =>
  v === "infected"
    ? "infected"
    : v === "suspicious"
      ? "suspicious"
      : v === "error"
        ? "error"
        : "clean";
/** clamd replies "stream: OK" or "stream: <Name> FOUND" or "... ERROR". */
export function parseClamReply(
  reply: string,
): ScanVerdict | { verdict: "error"; signature: null; detail: string } {
  const r = reply.replace(/\0/g, "").trim();
  if (/ OK$/.test(r)) return { verdict: "clean", signature: null, detail: null };
  const m = / (.+) FOUND$/.exec(r);
  if (m) return { verdict: "infected", signature: m[1], detail: "ClamAV signature match." };
  return {
    verdict: "error",
    signature: null,
    detail: r.slice(0, 200) || "Empty reply from the scanner.",
  };
}

/* ---- FIL010/020 metadata and categories ---- */
export function metaProblem(m: {
  title?: string | null;
  description?: string | null;
  category?: string | null;
  tags?: string[] | null;
  sensitivity?: string | null;
}): string | null {
  if (m.title && m.title.length > 200) return "The title can be at most 200 characters.";
  if (m.description && m.description.length > 2000)
    return "The description can be at most 2000 characters.";
  if (m.category && !(CATEGORIES as readonly string[]).includes(m.category))
    return `Category must be one of: ${CATEGORIES.join(", ")}.`;
  if (m.sensitivity && !(SENSITIVITY as readonly string[]).includes(m.sensitivity))
    return `Sensitivity must be one of: ${SENSITIVITY.join(", ")}.`;
  if (m.tags && (m.tags.length > 15 || m.tags.some((t) => !t.trim() || t.length > 40)))
    return "Use up to 15 tags of 1 to 40 characters.";
  return null;
}
export const normaliseTags = (tags: string[]) =>
  [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 15);
export function defaultCategory(
  kind: string,
  context: "lecture" | "assignment" | "evidence" | "exam" | "upload",
): string {
  return context === "upload"
    ? kind === "video" || kind === "audio"
      ? "lecture"
      : "other"
    : context;
}
export function categoryChangeProblem(role: string, from: string, to: string): string | null {
  if (!(CATEGORIES as readonly string[]).includes(to))
    return `Category must be one of: ${CATEGORIES.join(", ")}.`;
  if ((to === "exam" || from === "exam") && !EXAM_OFFICE.includes(role))
    return "Only the exam office can move files into or out of the exam category.";
  return null;
}

/* ---- FIL021 folders ---- */
export type FolderNode = { id: string; parentId: string | null; name: string };
export const MAX_FOLDER_DEPTH = 8;
export function folderNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "Give the folder a name.";
  if (n.length > 80) return "Folder names can be at most 80 characters.";
  if (/[\\/:*?"<>|]/.test(n)) return 'Folder names cannot contain \\ / : * ? " < > |.';
  if (n === "." || n === "..") return "That name isn't allowed.";
  return null;
}
export function depthOf(nodes: FolderNode[], id: string | null): number {
  let d = 0;
  const by = new Map(nodes.map((n) => [n.id, n]));
  let cur = id;
  const seen = new Set<string>();
  while (cur && by.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    d++;
    cur = by.get(cur)!.parentId;
  }
  return d;
}
/** Moving `id` under `newParentId` must not create a loop (a folder inside itself or its own descendant). */
export function wouldCycle(nodes: FolderNode[], id: string, newParentId: string | null): boolean {
  if (!newParentId) return false;
  const by = new Map(nodes.map((n) => [n.id, n]));
  let cur: string | null = newParentId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === id) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
    cur = by.get(cur)?.parentId ?? null;
  }
  return false;
}
export function moveProblem(
  nodes: FolderNode[],
  id: string,
  newParentId: string | null,
): string | null {
  if (wouldCycle(nodes, id, newParentId))
    return "A folder can't be moved inside itself or one of its own sub-folders.";
  const sub = (function h(x: string): number {
    const kids = nodes.filter((n) => n.parentId === x);
    return 1 + (kids.length ? Math.max(...kids.map((k) => h(k.id))) : 0);
  })(id);
  if (depthOf(nodes, newParentId) + sub > MAX_FOLDER_DEPTH)
    return `Folders can be at most ${MAX_FOLDER_DEPTH} levels deep.`;
  const me = nodes.find((n) => n.id === id);
  if (
    me &&
    nodes.some(
      (n) =>
        n.id !== id && n.parentId === newParentId && n.name.toLowerCase() === me.name.toLowerCase(),
    )
  )
    return "That folder already has a sub-folder with this name.";
  return null;
}
export const pathOf = (nodes: FolderNode[], id: string | null): string => {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  const seen = new Set<string>();
  let cur = id;
  while (cur && by.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    out.unshift(by.get(cur)!.name);
    cur = by.get(cur)!.parentId;
  }
  return "/" + out.join("/");
};

/* ---- FIL011/012 versions ---- */
export type VersionRow = { versionNo: number };
export const nextVersionNo = (current: number) => current + 1;
export function replaceProblem(
  a: { id: string; ownerUserId: string; kind: string },
  b: { id: string; ownerUserId: string; kind: string },
  actorId: string,
  actorRole: string,
): string | null {
  if (a.id === b.id) return "Choose a different file to replace it with.";
  if (a.kind !== b.kind) return `A ${a.kind} file can only be replaced by another ${a.kind} file.`;
  if (b.ownerUserId !== actorId && actorRole !== "SUPER_ADMIN")
    return "You can only use a file you uploaded yourself as the replacement.";
  return null;
}
export function restoreProblem(
  currentVersion: number,
  target: number,
  existing: number[],
): string | null {
  if (target === currentVersion) return "That is already the live version.";
  return existing.includes(target) ? null : `Version ${target} isn't in the history.`;
}
export const MAX_VERSIONS = 25;

/* ---- FIL018 duplicates ---- */
export function groupDuplicates<T extends { sha256: string | null; sizeBytes: number }>(
  rows: T[],
): T[][] {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    if (!r.sha256) continue;
    const k = `${r.sha256}:${r.sizeBytes}`;
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
}
export const wastedBytes = (groups: { sizeBytes: number }[][]) =>
  groups.reduce((s, g) => s + g[0].sizeBytes * (g.length - 1), 0);

/* ---- FIL019 search ---- */
export type SearchSpec = {
  text: string;
  kind?: string;
  category?: string;
  from?: Date;
  to?: Date;
  tag?: string;
  minMb?: number;
  maxMb?: number;
};
/** "lab report kind:document cat:evidence tag:term1 from:2026-01-01 to:2026-06-30 min:1 max:20" */
export function parseSearch(q: string): SearchSpec {
  const spec: SearchSpec = { text: "" };
  const rest: string[] = [];
  for (const tok of q.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(kind|cat|category|tag|from|to|min|max):(.+)$/i.exec(tok);
    if (!m) {
      rest.push(tok);
      continue;
    }
    const k = m[1].toLowerCase(),
      v = m[2];
    if (k === "kind") spec.kind = v.toLowerCase();
    else if (k === "cat" || k === "category") spec.category = v.toLowerCase();
    else if (k === "tag") spec.tag = v.toLowerCase();
    else if (k === "from" || k === "to") {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) spec[k] = d;
    } else {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) k === "min" ? (spec.minMb = n) : (spec.maxMb = n);
    }
  }
  spec.text = rest.join(" ").slice(0, 100);
  return spec;
}
export const searchProblem = (s: SearchSpec): string | null =>
  s.from && s.to && s.from > s.to
    ? "The 'from' date must be before the 'to' date."
    : s.kind && !["video", "audio", "image", "document", "archive"].includes(s.kind)
      ? "kind must be video, audio, image, document or archive."
      : s.category && !(CATEGORIES as readonly string[]).includes(s.category)
        ? `category must be one of: ${CATEGORIES.join(", ")}.`
        : null;

/* ---- FIL022/023 bulk ---- */
export const BULK_MAX_FILES = 50;
export const BULK_MAX_MB = 1000;
export const BULK_DOWNLOAD_MAX = 100;
export type ManifestItem = { name: string; mimeType: string; sizeBytes: number };
export function validateManifest(items: ManifestItem[]): {
  ok: boolean;
  accepted: (ManifestItem & { kind: string; ext: string })[];
  rejected: { name: string; reason: string }[];
  totalBytes: number;
  batchProblem: string | null;
} {
  const accepted: (ManifestItem & { kind: string; ext: string })[] = [];
  const rejected: { name: string; reason: string }[] = [];
  const seen = new Set<string>();
  let total = 0;
  if (!items.length)
    return { ok: false, accepted, rejected, totalBytes: 0, batchProblem: "Add at least one file." };
  if (items.length > BULK_MAX_FILES)
    return {
      ok: false,
      accepted,
      rejected,
      totalBytes: 0,
      batchProblem: `A batch can hold at most ${BULK_MAX_FILES} files.`,
    };
  for (const it of items) {
    const name = sanitizeFilename(it.name);
    const key = name.toLowerCase();
    if (seen.has(key)) {
      rejected.push({ name, reason: "Listed twice in this batch." });
      continue;
    }
    seen.add(key);
    if (!Number.isFinite(it.sizeBytes) || it.sizeBytes <= 0) {
      rejected.push({ name, reason: "The file is empty." });
      continue;
    }
    const c = classifyUpload(it.mimeType, name);
    if (!c.ok) {
      rejected.push({ name, reason: c.message });
      continue;
    }
    accepted.push({ ...it, name, kind: c.kind, ext: c.ext });
    total += it.sizeBytes;
  }
  const batchProblem =
    total > BULK_MAX_MB * MB
      ? `The batch is ${(total / MB).toFixed(0)} MB; the limit is ${BULK_MAX_MB} MB.`
      : null;
  return {
    ok: !batchProblem && accepted.length > 0,
    accepted,
    rejected,
    totalBytes: total,
    batchProblem,
  };
}
export function downloadSelectionProblem(ids: string[]): string | null {
  if (!ids.length) return "Choose at least one file.";
  if (new Set(ids).size > BULK_DOWNLOAD_MAX)
    return `At most ${BULK_DOWNLOAD_MAX} files per download.`;
  return null;
}
export function zipNames(items: { id: string; name: string }[]): { id: string; entry: string }[] {
  const used = new Map<string, number>();
  return items.map((i) => {
    const base = sanitizeFilename(i.name);
    const k = base.toLowerCase();
    const n = used.get(k) ?? 0;
    used.set(k, n + 1);
    if (!n) return { id: i.id, entry: base };
    const dot = base.lastIndexOf(".");
    return {
      id: i.id,
      entry: dot > 0 ? `${base.slice(0, dot)} (${n})${base.slice(dot)}` : `${base} (${n})`,
    };
  });
}

/* ---- FIL024 retention ---- */
export type Policy = {
  key: string;
  category: string | null;
  retainDays: number;
  action: string;
  active: boolean;
};
export const policyProblem = (p: { key: string; retainDays: number; action: string }) =>
  !/^[a-z0-9][a-z0-9-]{1,40}$/.test(p.key)
    ? "Policy keys use lowercase letters, digits and dashes (2–41 characters)."
    : !Number.isInteger(p.retainDays) || p.retainDays < 1 || p.retainDays > 36_500
      ? "Retention must be between 1 and 36,500 days."
      : !["archive", "delete"].includes(p.action)
        ? "Action must be archive or delete."
        : null;
export const retainUntilFor = (createdAt: Date, retainDays: number) =>
  new Date(createdAt.getTime() + retainDays * DAY);
export function policyFor(
  policies: Policy[],
  category: string,
  key?: string | null,
): Policy | null {
  const act = policies.filter((p) => p.active);
  return (
    (key ? act.find((p) => p.key === key) : null) ??
    act.find((p) => p.category === category) ??
    null
  );
}
export type RetentionCandidate = {
  retainUntil: Date | null;
  retentionAction: string | null;
  archivedAt: Date | null;
  deletedAt: Date | null;
  sensitivity: string;
};
/** What the retention sweep should do now: nothing, archive, or ask for deletion (sensitive files go through approval, never straight to the bin). */
export function retentionDue(
  c: RetentionCandidate,
  now: Date,
): "none" | "archive" | "delete" | "request_delete" {
  if (!c.retainUntil || c.retainUntil > now || c.deletedAt) return "none";
  if (c.retentionAction === "delete")
    return c.sensitivity === "normal" ? "delete" : "request_delete";
  return c.archivedAt ? "none" : "archive";
}
export const underHold = (retainUntil: Date | null, now: Date) =>
  !!retainUntil && retainUntil > now;

/* ---- FIL025 archive ---- */
export function archiveProblem(
  m: { archivedAt: Date | null; deletedAt: Date | null; sensitivity: string },
  restoring: boolean,
): string | null {
  if (m.deletedAt) return "This file is in the recovery bin. Restore it first.";
  if (restoring) return m.archivedAt ? null : "This file isn't archived.";
  return m.archivedAt ? "This file is already archived." : null;
}

/* ---- FIL026 deletion approval ---- */
export const needsApproval = (sensitivity: string, category: string) =>
  sensitivity !== "normal" || ["evidence", "exam", "assessment"].includes(category);
export function approvalProblem(
  r: { status: string; requestedById: string },
  deciderId: string,
): string | null {
  if (r.status !== "pending") return `This request was already ${r.status}.`;
  if (r.requestedById === deciderId) return "A different person must decide this request.";
  return null;
}
export const deletionReasonProblem = (reason: string) =>
  reason.trim().length < 10
    ? "Give a reason of at least 10 characters."
    : reason.length > 500
      ? "Keep the reason under 500 characters."
      : null;
export const APPROVERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "QA_OFFICER",
  "EXAMINATION_OFFICER",
];

/* ---- FIL027 recoverable deletion ---- */
export const purgeAfterFrom = (now: Date, days = RECOVERY_DAYS) =>
  new Date(now.getTime() + days * DAY);
export function recoverProblem(
  m: { deletedAt: Date | null; purgeAfter: Date | null },
  now: Date,
): string | null {
  if (!m.deletedAt) return "This file isn't in the recovery bin.";
  if (m.purgeAfter && m.purgeAfter <= now)
    return "The recovery window has closed; the file is due to be erased.";
  return null;
}
export const purgeable = (
  m: { deletedAt: Date | null; purgeAfter: Date | null; retainUntil: Date | null },
  now: Date,
) => !!m.deletedAt && !!m.purgeAfter && m.purgeAfter <= now && !underHold(m.retainUntil, now);
export const daysLeft = (purgeAfter: Date | null, now: Date) =>
  purgeAfter ? Math.max(0, Math.ceil((purgeAfter.getTime() - now.getTime()) / DAY)) : null;

/* ---- FIL028 usage report ---- */
export type UsageRow = {
  ownerUserId: string;
  courseId: string | null;
  kind: string;
  sizeBytes: number;
  category: string;
};
export function summariseUsage(rows: UsageRow[], top = 20) {
  const sum = (key: (r: UsageRow) => string) => {
    const m = new Map<string, { key: string; bytes: number; files: number }>();
    for (const r of rows) {
      const k = key(r);
      const e = m.get(k) ?? { key: k, bytes: 0, files: 0 };
      e.bytes += r.sizeBytes;
      e.files++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.bytes - a.bytes);
  };
  return {
    totalBytes: rows.reduce((s, r) => s + r.sizeBytes, 0),
    files: rows.length,
    byKind: sum((r) => r.kind),
    byCategory: sum((r) => r.category),
    topUsers: sum((r) => r.ownerUserId).slice(0, top),
    topCourses: sum((r) => r.courseId ?? "(no course)").slice(0, top),
  };
}
export const humanSize = (b: number) =>
  b >= 1073741824
    ? (b / 1073741824).toFixed(2) + " GB"
    : b >= MB
      ? (b / MB).toFixed(1) + " MB"
      : b >= 1024
        ? (b / 1024).toFixed(0) + " KB"
        : b + " B";

/* ---- FIL032 integrity ---- */
export function integrityVerdict(
  expected: string | null,
  actual: string | null,
): { ok: boolean; detail: string } {
  if (!expected) return { ok: true, detail: "No checksum on record; recorded the current one." };
  if (!actual) return { ok: false, detail: "The stored bytes are missing." };
  return actual === expected
    ? { ok: true, detail: "Checksum matches." }
    : { ok: false, detail: "The stored bytes no longer match the checksum recorded at upload." };
}
export const integrityBatch = (n: number) => Math.min(200, Math.max(1, Math.floor(n || 50)));

/* ---- FIL034 restricted exam files ---- */
/** Exam-office staff always; external examiners only with a live grant (checked by the caller); nobody else. */
export function examFileAccess(
  role: string,
  hasExaminerGrant: boolean,
): { allowed: boolean; reason: string | null } {
  if (EXAM_OFFICE.includes(role)) return { allowed: true, reason: null };
  if (role === "EXTERNAL_EXAMINER" && hasExaminerGrant) return { allowed: true, reason: null };
  return {
    allowed: false,
    reason:
      role === "EXTERNAL_EXAMINER"
        ? "Your examiner access doesn't cover this file."
        : "Examination files are restricted to the exam office.",
  };
}
export const isRestricted = (sensitivity: string, category: string) =>
  sensitivity === "restricted_exam" || category === "exam";

/* ---- FIL035 access log ---- */
export const ACCESS_ACTIONS = [
  "view",
  "download",
  "upload",
  "replace",
  "restore_version",
  "delete",
  "recover",
  "archive",
  "unarchive",
  "scan",
  "deny",
] as const;
export function logFilterProblem(f: {
  from?: string;
  to?: string;
  action?: string;
}): string | null {
  if (f.action && !(ACCESS_ACTIONS as readonly string[]).includes(f.action))
    return `action must be one of: ${ACCESS_ACTIONS.join(", ")}.`;
  if (f.from && Number.isNaN(new Date(f.from).getTime())) return "'from' isn't a valid date.";
  if (f.to && Number.isNaN(new Date(f.to).getTime())) return "'to' isn't a valid date.";
  return null;
}
export const mayReadLog = (role: string, ownsFile: boolean) =>
  ownsFile || ["SUPER_ADMIN", "AUDITOR", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL"].includes(role);
