import { defineService } from "../../core/service";
export interface Examiner {
  id: string;
  name: string;
  licenceNo?: string;
  licenceExpires?: string;
  suspendedFrom?: string;
  suspendedTo?: string;
  scope: Array<{ trade: string; grade: string }>;
  employer?: string;
  relatives?: string[];
}
/** Is this person authorised to examine THIS candidate on THIS date? Checks licence validity, suspension, trade/grade scope, and conflicts (their own trainees, relatives, same employer). */
export default defineService<
  {
    examiner: Examiner;
    candidate: {
      id: string;
      trade: string;
      grade: string;
      trainerIds: string[];
      employer?: string;
    };
    examDate: string;
  },
  { authorised: boolean; blockers: string[]; warnings: string[] }
>(
  {
    code: "POE-NITA-014",
    name: "Support examiner identity and authorisation records",
    roles: ["centre_manager", "programme_coordinator", "qa_officer"],
  },
  ({ examiner: e, candidate: c, examDate }) => {
    const b: string[] = [];
    const w: string[] = [];
    if (!e.licenceNo) b.push("no licence number on record");
    if (!e.licenceExpires) b.push("licence expiry not recorded");
    else if (e.licenceExpires < examDate) b.push(`licence expired ${e.licenceExpires}`);
    else if (Date.parse(e.licenceExpires) - Date.parse(examDate) < 30 * 86400000)
      w.push("licence expires within 30 days of the exam");
    if (
      e.suspendedFrom &&
      e.suspendedFrom <= examDate &&
      (!e.suspendedTo || e.suspendedTo >= examDate)
    )
      b.push("suspended on the exam date");
    if (!e.scope.some((s) => s.trade === c.trade && s.grade === c.grade))
      b.push(`not authorised for ${c.trade} grade ${c.grade}`);
    if (c.trainerIds.includes(e.id)) b.push("examiner trained this candidate");
    if (e.relatives?.includes(c.id)) b.push("declared relative of the candidate");
    if (e.employer && c.employer && e.employer === c.employer)
      w.push("examiner and candidate share an employer");
    return { authorised: !b.length, blockers: b, warnings: w };
  },
);
