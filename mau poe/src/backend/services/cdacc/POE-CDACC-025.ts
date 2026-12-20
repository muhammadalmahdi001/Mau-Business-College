import { defineService } from "../../core/service";
/** Marked scripts and observation sheets: each has a marker, a date, a candidate, a retained scan (hash), amendments only with initials + reason (no silent overwrite), and a retention date that satisfies the configured minimum. */
export default defineService<
  {
    records: Array<{
      id: string;
      kind: "script" | "observation";
      candidateId: string;
      markerId?: string;
      markedOn?: string;
      scanSha256?: string;
      amendments?: Array<{ at: string; by: string; reason?: string; from: string; to: string }>;
      retainUntil?: string;
    }>;
    minRetentionYears: number;
    examDate: string;
  },
  { ok: boolean; problems: Array<{ id: string; issue: string }>; suspectAmendments: string[] }
>(
  {
    code: "POE-CDACC-025",
    name: "Support applicable marked scripts and observation records",
    roles: ["internal_assessor", "qa_officer", "registrar", "internal_verifier"],
  },
  ({ records, minRetentionYears, examDate }) => {
    const problems: Array<{ id: string; issue: string }> = [];
    const sus: string[] = [];
    const minDate = new Date(Date.parse(examDate) + minRetentionYears * 365.25 * 86400000)
      .toISOString()
      .slice(0, 10);
    for (const r of records) {
      const p = (m: string) => problems.push({ id: r.id, issue: m });
      if (!r.markerId) p("marker not recorded");
      if (!r.markedOn) p("marking date not recorded");
      else if (r.markedOn < examDate) p("marked before the assessment date");
      if (!r.scanSha256 || !/^[a-f0-9]{64}$/i.test(r.scanSha256))
        p("no retained scan (SHA-256) of the original");
      if (!r.retainUntil) p("retention date not set");
      else if (r.retainUntil < minDate)
        p(`retention ends before the required ${minRetentionYears} years (${minDate})`);
      for (const a of r.amendments ?? []) {
        if (!a.by || !a.reason?.trim()) {
          p(`amendment on ${a.at.slice(0, 10)} has no initials/reason`);
          sus.push(r.id);
        }
        if (r.markedOn && a.at.slice(0, 10) < r.markedOn) {
          p("amendment dated before marking");
          sus.push(r.id);
        }
        if (r.markerId && a.by !== r.markerId) sus.push(r.id);
      }
    }
    return { ok: !problems.length, problems, suspectAmendments: [...new Set(sus)] };
  },
);
