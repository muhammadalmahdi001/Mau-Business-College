import type { Feature, Summary } from "./kit";

/**
 * Decision (F10): which task screens keep a lasting record.
 *
 * A screen that only CHECKS something (is this assessor authorised, is the evidence current, does the sample cover everyone, check the
 * trial balance ...) stays check-only on purpose: its answer is only as good as the data at that moment, and saving every check would fill the
 * record with stale verdicts. The screens listed here are different: what the person types IS the thing to keep (a finding, a plan, a note,
 * an observation, a recommendation). They now write a record, filed by theme and shown under Records, and the result says so.
 *
 * A saved record is only a record. It does not change a decision, a result or a portfolio's state: those are changed by the dedicated
 * tasks that already do so. Controlled changes (for example correcting a decision) are deliberately NOT in this list.
 */
export const RECORD_THEMES: Record<string, { label: string; codes: string[] }> = {
  "assessment-note": {
    label: "Assessment note",
    codes: [
      "ASSR-010",
      "ASSR-011",
      "ASSR-013",
      "ASSR-019",
      "ASSR-020",
      "ASSR-021",
      "ASSR-029",
      "ASSR-030",
      "ASMT-003",
      "ASMT-004",
      "ASMT-005",
      "ASMT-007",
      "ASMT-009",
      "ASMT-010",
      "ASMT-011",
      "ASMT-012",
      "ASMT-013",
      "ASMT-014",
      "ASMT-015",
      "ASMT-029",
      "ASMT-038",
      "SUB-020",
    ],
  },
  "evidence-note": {
    label: "Evidence note",
    codes: [
      "EVID-011",
      "EVID-012",
      "EVID-015",
      "EVID-016",
      "EVID-017",
      "EVID-018",
      "EVID-019",
      "EVID-020",
      "EVID-026",
      "EVID-028",
      "EVID-029",
      "EVID-030",
      "EVID-031",
      "EVID-032",
      "EVID-043",
      "QUAL-015",
      "QUAL-016",
      "QUAL-021",
    ],
  },
  "verification-note": { label: "Verification note", codes: ["VER-017", "VER-025", "VER-027"] },
  "appeal-note": {
    label: "Appeal note",
    codes: ["APPEAL-003", "APPEAL-005", "APPEAL-006", "APPEAL-008", "APPEAL-010", "APPEAL-011"],
  },
  "workplace-note": {
    label: "Workplace note",
    codes: ["WORK-004", "WORK-009", "WORK-010", "WORK-012", "WORK-014", "WORK-019"],
  },
  "rpl-note": {
    label: "Recognition of prior learning note",
    codes: ["RPL-002", "RPL-007", "RPL-009", "RPL-010", "RPL-011", "RPL-012", "RPL-013", "RPL-014"],
  },
  "lab-note": {
    label: "Virtual lab evidence note",
    codes: ["VBL-003", "VBL-004", "VBL-006", "VBL-007", "VBL-008", "VBL-009", "VBL-012", "VBL-018"],
  },
  "decision-note": { label: "Decision note", codes: ["DEC-009", "DEC-013", "DEC-014", "DEC-017"] },
  "portfolio-note": {
    label: "Portfolio note",
    codes: [
      "CORE-005",
      "CORE-007",
      "ID-002",
      "FOL-013",
      "FOL-014",
      "ACC-011",
      "ACC-012",
      "ACC-014",
      "SEC-025",
    ],
  },
};
export const RECORD_NOTE_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(RECORD_THEMES).map(([k, v]) => [k, v.label]),
);
const THEME_OF = new Map<string, string>();
for (const [theme, d] of Object.entries(RECORD_THEMES))
  for (const c of d.codes) THEME_OF.set(`POE-${c}`, theme);

/** Adds `save` (and a closing line in the result) to every listed screen that has none. Idempotent. Returns the codes it changed. */
export function applyRecordSaves(specs: Feature[]): string[] {
  const changed: string[] = [];
  for (const f of specs) {
    const theme = THEME_OF.get(f.code);
    if (!theme || f.save) continue;
    const label = RECORD_THEMES[theme].label;
    const orig = f.summarise;
    f.save = (out, v, x) => {
      const subject = String(v.portfolioId ?? v.learnerId ?? v.appealId ?? v.unitId ?? "general");
      const key = `${f.code}:${subject}:${x.now.getTime()}`;
      x.putRec(theme, key, {
        code: f.code,
        title: f.title,
        subject,
        learnerId: v.learnerId,
        portfolioId: v.portfolioId,
        values: JSON.parse(
          JSON.stringify(v ?? {}, (_k, val) =>
            typeof val === "string" && val.length > 2000 ? val.slice(0, 2000) : val,
          ),
        ),
        headline: (orig ? orig(out, v, x) : { headline: "Done." }).headline,
      });
    };
    f.summarise = (out, v, x): Summary => {
      const s: Summary = orig ? orig(out, v, x) : { headline: "Done.", tone: "success" };
      return {
        ...s,
        facts: [...(s.facts ?? []), ["Kept on file", `${label}, shown under Records`]],
      };
    };
    changed.push(f.code);
  }
  return changed;
}
