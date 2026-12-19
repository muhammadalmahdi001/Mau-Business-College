// B3 ADS-017 — pure rules for turning several record types into one readable application timeline.
export type TrailEntry = {
  at: string;
  source: "event" | "message" | "document" | "offer" | "appeal" | "audit" | "eligibility";
  title: string;
  detail: string;
  by: string;
  visibleToApplicant: boolean;
};
export const SOURCES: { id: TrailEntry["source"]; label: string }[] = [
  { id: "event", label: "Journey steps" },
  { id: "message", label: "Messages" },
  { id: "document", label: "Documents" },
  { id: "offer", label: "Offers" },
  { id: "appeal", label: "Appeals" },
  { id: "eligibility", label: "Eligibility" },
  { id: "audit", label: "Staff actions" },
];

const AUDIT_WORDS: Record<string, string> = {
  OFFER_ISSUE: "Offer issued",
  APPEAL_MOVE: "Appeal moved",
  ELIGIBILITY_EVALUATED: "Eligibility evaluated",
  ELIGIBILITY_RELEASED: "Eligibility result released",
  ELIGIBILITY_FACTS: "Eligibility facts recorded",
  DUPLICATE_MERGED: "Duplicate case merged",
  DUPLICATE_DISMISSED: "Duplicate case dismissed",
  CORRECTION_DECIDED: "Correction decided",
};
export const auditTitle = (action: string) =>
  AUDIT_WORDS[action.replace(/^B2_ADM_|^B3_ADM_/, "")] ??
  action
    .replace(/^B[23]_ADM_/, "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());

export function mergeTrail(parts: TrailEntry[][]): TrailEntry[] {
  return parts.flat().sort((a, b) => b.at.localeCompare(a.at));
}

export function filterTrail(
  entries: TrailEntry[],
  f: { sources?: string[]; staffOnly?: boolean; q?: string },
): TrailEntry[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return entries.filter(
    (e) =>
      (!f.sources?.length || f.sources.includes(e.source)) &&
      (!f.staffOnly || !e.visibleToApplicant) &&
      (!q || `${e.title} ${e.detail} ${e.by}`.toLowerCase().includes(q)),
  );
}

export function trailCsv(entries: TrailEntry[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [
    "When,Kind,What happened,Detail,By,Applicant can see",
    ...entries.map((e) =>
      [e.at, e.source, e.title, e.detail, e.by, e.visibleToApplicant ? "yes" : "no"]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}

export const searchProblem = (q: string): string | null =>
  q.trim().length < 3 ? "Type at least 3 characters of a name, reference or e-mail." : null;
