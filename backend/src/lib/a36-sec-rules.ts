// A36 SEC — pure rules: key-rotation schedule, scanner-report parsers (npm audit, SARIF, OWASP ZAP), pen-test lifecycle, backup protection, privacy-impact scoring, breach notices, processor/DPA status, cross-border transfers, RPO/RTO. No database here.
import { createHash } from "node:crypto";
const DAY = 86_400_000;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/* ---- SEC021 key rotation ---- */
export function keyProblem(k: {
  name: string;
  purpose: string;
  rotateEveryDays: number;
}): string | null {
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(k.name))
    return "Name the key as its environment variable, like JWT_SECRET.";
  if (k.purpose.trim().length < 5) return "Say what the key protects.";
  if (!Number.isInteger(k.rotateEveryDays) || k.rotateEveryDays < 7 || k.rotateEveryDays > 730)
    return "Rotate every 7 to 730 days.";
  return null;
}
export const nextRotation = (last: Date, days: number) => new Date(last.getTime() + days * DAY);
export const keyState = (next: Date, now: Date): "ok" | "due_soon" | "overdue" =>
  next <= now ? "overdue" : next.getTime() - now.getTime() <= 14 * DAY ? "due_soon" : "ok";
export const rotatedProblem = (last: Date, at: Date, now: Date) =>
  at > now
    ? "The rotation date can't be in the future."
    : at <= last
      ? "That is not later than the last rotation."
      : null;

/* ---- SEC031/032/033 scanner reports ---- */
export type Finding = {
  title: string;
  component: string;
  severity: "low" | "medium" | "high" | "critical";
  cvss?: number | null;
  description?: string;
};
const SEV = new Set(["low", "medium", "high", "critical"]);
export function parseNpmAudit(j: any): Finding[] {
  const out: Finding[] = [];
  const v = j?.vulnerabilities;
  if (!v || typeof v !== "object") return out;
  for (const [pkg, e] of Object.entries<any>(v)) {
    const via = (Array.isArray(e?.via) ? e.via : []).filter(
      (x: unknown) => x && typeof x === "object",
    );
    const sev = e?.severity === "moderate" ? "medium" : String(e?.severity ?? "");
    if (!SEV.has(sev)) continue;
    const first = via[0];
    out.push({
      title: String(first?.title ?? `Vulnerable dependency ${pkg}`).slice(0, 200),
      component: `${pkg}${first?.range ? ` ${first.range}` : ""}`.slice(0, 200),
      severity: sev as Finding["severity"],
      cvss:
        typeof first?.cvss?.score === "number" && first.cvss.score > 0 ? first.cvss.score : null,
      description: first?.url
        ? `Advisory: ${first.url}${e?.fixAvailable ? " (a fix is available)" : ""}`
        : undefined,
    });
  }
  return out;
}
export function parseSarif(j: any): Finding[] {
  const out: Finding[] = [];
  for (const run of Array.isArray(j?.runs) ? j.runs : [])
    for (const r of Array.isArray(run?.results) ? run.results : []) {
      const lvl = String(r?.level ?? "warning");
      const sev = lvl === "error" ? "high" : lvl === "warning" ? "medium" : "low";
      const loc = r?.locations?.[0]?.physicalLocation;
      const file = loc?.artifactLocation?.uri ?? "unknown file";
      out.push({
        title: String(r?.message?.text ?? r?.ruleId ?? "Static finding").slice(0, 200),
        component: `${file}${loc?.region?.startLine ? `:${loc.region.startLine}` : ""}`.slice(
          0,
          200,
        ),
        severity: (r?.properties?.severity && SEV.has(r.properties.severity)
          ? r.properties.severity
          : sev) as Finding["severity"],
        description: r?.ruleId ? `Rule ${r.ruleId}` : undefined,
      });
    }
  return out;
}
export function parseZap(j: any): Finding[] {
  const out: Finding[] = [];
  for (const s of Array.isArray(j?.site) ? j.site : [])
    for (const a of Array.isArray(s?.alerts) ? s.alerts : []) {
      const code = String(a?.riskcode ?? "0");
      const sev = code === "3" ? "high" : code === "2" ? "medium" : code === "1" ? "low" : null;
      if (!sev) continue;
      const uri = a?.instances?.[0]?.uri ?? s?.["@name"] ?? "site";
      out.push({
        title: String(a?.name ?? a?.alert ?? "Dynamic finding").slice(0, 200),
        component: String(uri).slice(0, 200),
        severity: sev as Finding["severity"],
        description:
          String(a?.desc ?? "")
            .replace(/<[^>]+>/g, "")
            .slice(0, 500) || undefined,
      });
    }
  return out;
}
export const reportProblem = (text: string) =>
  !text.trim()
    ? "Paste the report."
    : text.length > 5_000_000
      ? "The report is larger than 5 MB."
      : null;
export const dedupe = (fs: Finding[]) => {
  const seen = new Set<string>();
  return fs.filter((f) => {
    const k = `${f.title}|${f.component}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/* ---- SEC034 pen testing ---- */
export const PEN_FLOW: Record<string, string[]> = {
  planned: ["in_progress"],
  in_progress: ["reported"],
  reported: ["closed"],
  closed: [],
};
export function penProblem(
  p: { title: string; vendor: string; scope: string; startsOn: Date; endsOn: Date },
  now: Date,
): string | null {
  if (p.title.trim().length < 5 || p.vendor.trim().length < 2)
    return "Give the test a title and the testing firm.";
  if (p.scope.trim().length < 20)
    return "Describe the scope: what is and isn't to be tested (at least 20 characters).";
  if (p.endsOn < p.startsOn) return "The end can't be before the start.";
  if (p.endsOn.getTime() - p.startsOn.getTime() > 90 * DAY)
    return "A test window is at most 90 days.";
  if (p.startsOn.getTime() < now.getTime() - DAY) return "The start can't be in the past.";
  return null;
}
export const penTransition = (from: string, to: string, openFindings: number) =>
  !(PEN_FLOW[from] ?? []).includes(to)
    ? `A test can't go from ${from} to ${to}.`
    : to === "closed" && openFindings > 0
      ? `${openFindings} finding(s) are still open. Fix or formally accept them first.`
      : null;
export const retestDue = (reportedAt: Date) => new Date(reportedAt.getTime() + 60 * DAY);

/* ---- SEC035 backup protection ---- */
export const MAX_BACKUP_AGE_HOURS = 48;
export function backupProblem(
  b: { name: string; takenAt: Date; location: string; sha256: string },
  now: Date,
): string | null {
  if (b.name.trim().length < 3 || b.location.trim().length < 3)
    return "Give the backup a name and where it is kept.";
  if (!/^[a-f0-9]{64}$/i.test(b.sha256)) return "The checksum must be a 64-character SHA-256.";
  if (b.takenAt > now) return "A backup can't be taken in the future.";
  return null;
}
export function protectionGaps(
  b: { takenAt: Date; encrypted: boolean; offsite: boolean; verifiedChecksum: boolean | null },
  now: Date,
): string[] {
  const g: string[] = [];
  if (!b.encrypted) g.push("not encrypted");
  if (!b.offsite) g.push("no off-site copy");
  if (b.verifiedChecksum === null) g.push("checksum never verified");
  else if (!b.verifiedChecksum) g.push("checksum MISMATCH — the copy is damaged");
  if (now.getTime() - b.takenAt.getTime() > MAX_BACKUP_AGE_HOURS * 3_600_000)
    g.push(`older than ${MAX_BACKUP_AGE_HOURS} hours`);
  return g;
}
export const checksumMatches = (recorded: string, seen: string) =>
  recorded.toLowerCase() === seen.trim().toLowerCase();

/* ---- SEC045 privacy-impact assessment ---- */
export type Risk = { risk: string; likelihood: number; impact: number; mitigation?: string };
export function riskProblems(rs: Risk[]): string | null {
  if (!rs.length) return "List at least one risk.";
  for (const r of rs) {
    if (r.risk.trim().length < 5) return "Describe each risk in a sentence.";
    if (![r.likelihood, r.impact].every((n) => Number.isInteger(n) && n >= 1 && n <= 5))
      return "Likelihood and impact are whole numbers from 1 to 5.";
  }
  return null;
}
export const riskScore = (rs: Risk[]) =>
  rs.reduce((m, r) => Math.max(m, r.likelihood * r.impact), 0);
export const riskLevel = (score: number, special: boolean): "low" | "medium" | "high" =>
  score >= 15 || (special && score >= 9) ? "high" : score >= 8 ? "medium" : "low";
export const unmitigated = (rs: Risk[]) =>
  rs.filter((r) => r.likelihood * r.impact >= 8 && !(r.mitigation ?? "").trim());
export function piaProblem(p: {
  title: string;
  systemName: string;
  purpose: string;
  dataCategories: string[];
}): string | null {
  if (p.title.trim().length < 5 || p.systemName.trim().length < 2)
    return "Give the assessment a title and name the system.";
  if (p.purpose.trim().length < 20)
    return "Describe the purpose of processing (at least 20 characters).";
  if (!p.dataCategories.length) return "List the categories of personal data.";
  return null;
}
export function piaDecisionProblem(
  p: { status: string; level: string; submittedById: string; unmitigated: number },
  decision: "approved" | "rejected",
  deciderId: string,
  note: string,
): string | null {
  if (p.status !== "submitted") return "Only a submitted assessment can be decided.";
  if (p.submittedById === deciderId) return "Someone other than the author must decide.";
  if (note.trim().length < 10) return "Give a reason of at least 10 characters.";
  if (decision === "approved" && p.level === "high" && p.unmitigated > 0)
    return "A high-risk assessment can't be approved while risks are unmitigated.";
  return null;
}

/* ---- SEC046 breach notices ---- */
export const AUDIENCES = ["regulator", "data_subjects"] as const;
export function breachNoticeProblem(
  i: { affectsPersonalData: boolean; status: string },
  audience: string,
  body: string,
): string | null {
  if (!(AUDIENCES as readonly string[]).includes(audience))
    return "Audience must be regulator or data_subjects.";
  if (!i.affectsPersonalData) return "This incident isn't marked as affecting personal data.";
  if (i.status === "reported") return "Triage the incident before drafting a notice.";
  if (body.trim().length < 50) return "The notice needs at least 50 characters.";
  return null;
}
export function regulatorText(
  i: {
    ref: string;
    title: string;
    description: string;
    category: string;
    severity: string;
    detectedAt: Date;
    containedAt: Date | null;
    rootCause: string | null;
  },
  affected: number,
  college: string,
): string {
  return [
    `To: Office of the Data Protection Commissioner (Kenya)`,
    `Re: Notification of a personal-data breach — ${i.ref}`,
    ``,
    `${college} notifies the Commissioner of a personal-data breach under section 43 of the Data Protection Act, 2019.`,
    ``,
    `What happened: ${i.title}. ${i.description}`,
    `Category: ${i.category.replace(/_/g, " ")}; severity: ${i.severity}.`,
    `Detected: ${i.detectedAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    `People affected: ${affected}.`,
    `Containment: ${i.containedAt ? `contained ${i.containedAt.toISOString().slice(0, 16).replace("T", " ")} UTC` : "in progress"}.`,
    `Cause: ${i.rootCause ?? "under investigation"}.`,
    ``,
    `Measures taken and contact for further information to be completed by the Data Protection Officer before sending.`,
  ].join("\n");
}
export const subjectText = (title: string) =>
  `We are writing to tell you about a security incident (${title}) that may involve your personal information. We have taken steps to contain it. Change your password if you have not recently, and contact the college office with any questions.`;
export const noticeSendProblem = (
  n: { status: string; draftedById: string; approvedById: string | null },
  actorId: string,
) =>
  n.status === "sent"
    ? "This notice was already sent."
    : n.status !== "approved"
      ? "A second person must approve the notice before it is sent."
      : null;
export const noticeApproveProblem = (
  n: { status: string; draftedById: string },
  actorId: string,
) =>
  n.status !== "draft"
    ? `This notice is already ${n.status}.`
    : n.draftedById === actorId
      ? "A second person must approve the notice."
      : null;
export const hoursToDeadline = (notifyBy: Date | null, now: Date) =>
  notifyBy ? Math.round((notifyBy.getTime() - now.getTime()) / 3_600_000) : null;

/* ---- SEC047 processors ---- */
export const TIERS = ["low", "medium", "high"] as const;
export function processorProblem(p: {
  name: string;
  service: string;
  dataCategories: string[];
  country: string;
  riskTier: string;
  contactEmail?: string | null;
}): string | null {
  if (p.name.trim().length < 2 || p.service.trim().length < 5)
    return "Give the processor's name and what it does for the college.";
  if (!p.dataCategories.length) return "List the personal data it handles.";
  if (p.country.trim().length < 2) return "State the country where the data is processed.";
  if (!(TIERS as readonly string[]).includes(p.riskTier))
    return "Risk tier must be low, medium or high.";
  if (p.contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.contactEmail))
    return "That contact e-mail isn't valid.";
  return null;
}
export const dpaState = (
  signed: Date | null,
  expires: Date | null,
  now: Date,
): "missing" | "expired" | "expiring" | "valid" =>
  !signed
    ? "missing"
    : expires && expires <= now
      ? "expired"
      : expires && expires.getTime() - now.getTime() <= 60 * DAY
        ? "expiring"
        : "valid";
export const reviewDue = (last: Date | null, every: number, created: Date, now: Date) =>
  now.getTime() - (last ?? created).getTime() > every * DAY;
export const dpaProblem = (signed: Date, expires: Date | null, now: Date) =>
  signed > now
    ? "The signing date can't be in the future."
    : expires && expires <= signed
      ? "The agreement must end after it was signed."
      : null;

/* ---- SEC048 cross-border transfers ---- */
export const MECHANISMS = [
  "adequacy",
  "standard_clauses",
  "binding_rules",
  "consent",
  "none",
] as const;
export const isHome = (country: string) => /^(ke|kenya)$/i.test(country.trim());
export function transferProblem(t: {
  country: string;
  mechanism: string;
  safeguards: string;
}): string | null {
  if (isHome(t.country)) return "The data stays in Kenya; no transfer review is needed.";
  if (t.country.trim().length < 2) return "Name the destination country.";
  if (!(MECHANISMS as readonly string[]).includes(t.mechanism))
    return `Mechanism must be one of: ${MECHANISMS.join(", ")}.`;
  if (t.safeguards.trim().length < 20) return "Describe the safeguards (at least 20 characters).";
  return null;
}
export function transferDecisionProblem(
  t: { status: string; requestedById: string; mechanism: string },
  approve: boolean,
  deciderId: string,
  note: string,
  dpa: "missing" | "expired" | "expiring" | "valid",
): string | null {
  if (t.status !== "pending") return `This review is already ${t.status}.`;
  if (t.requestedById === deciderId) return "Someone other than the requester must decide.";
  if (note.trim().length < 10) return "Give a reason of at least 10 characters.";
  if (approve && t.mechanism === "none")
    return "A transfer with no legal mechanism can't be approved.";
  if (approve && (dpa === "missing" || dpa === "expired"))
    return "The processor has no valid data-processing agreement.";
  return null;
}
export const transferExpiry = (decidedAt: Date) => new Date(decidedAt.getTime() + 365 * DAY);

/* ---- SEC059 RPO / RTO ---- */
export const OBJECTIVE_TIERS: Record<string, { maxRpo: number; maxRto: number }> = {
  critical: { maxRpo: 60, maxRto: 240 },
  standard: { maxRpo: 1440, maxRto: 1440 },
  low: { maxRpo: 10080, maxRto: 4320 },
};
export function objectiveProblem(o: {
  systemName: string;
  tier: string;
  rpoMinutes: number;
  rtoMinutes: number;
}): string | null {
  if (o.systemName.trim().length < 2) return "Name the system.";
  const t = OBJECTIVE_TIERS[o.tier];
  if (!t) return "Tier must be critical, standard or low.";
  if (![o.rpoMinutes, o.rtoMinutes].every((n) => Number.isInteger(n) && n >= 1 && n <= 43_200))
    return "RPO and RTO are whole minutes from 1 to 43,200.";
  if (o.rpoMinutes > t.maxRpo)
    return `A ${o.tier} system can't allow more than ${t.maxRpo} minutes of data loss.`;
  if (o.rtoMinutes > t.maxRto)
    return `A ${o.tier} system can't take more than ${t.maxRto} minutes to recover.`;
  return null;
}
export function objectiveStatus(
  o: { rpoMinutes: number; rtoMinutes: number },
  m: { backupAgeMinutes: number | null; restoreMinutes: number | null },
): { status: "meets" | "misses" | "unproven"; reasons: string[] } {
  const reasons: string[] = [];
  if (m.backupAgeMinutes === null) reasons.push("no backup on record");
  else if (m.backupAgeMinutes > o.rpoMinutes)
    reasons.push(`newest backup is ${m.backupAgeMinutes} min old; RPO is ${o.rpoMinutes}`);
  if (m.restoreMinutes === null) reasons.push("no passing restore test");
  else if (m.restoreMinutes > o.rtoMinutes)
    reasons.push(`last restore took ${m.restoreMinutes} min; RTO is ${o.rtoMinutes}`);
  const misses = reasons.some((r) => r.includes("RPO is") || r.includes("RTO is"));
  return { status: misses ? "misses" : reasons.length ? "unproven" : "meets", reasons };
}
