import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    request: {
      id: string;
      type: "access" | "correction" | "deletion";
      receivedOn: string;
      subjectVerified: boolean;
      status: "received" | "in_progress" | "completed" | "refused";
    };
    legalHold: boolean;
    assessmentRecordsRetained: boolean;
    responseDays: number;
    asOf: string;
  },
  { dueOn: string; daysLeft: number; overdue: boolean; handling: string[]; blockers: string[] }
>(
  {
    code: "POE-SEC-026",
    name: "Support authorised personal-data access and correction requests",
    roles: ["registrar", "institution_admin", "qa_officer"],
  },
  ({ request: r, legalHold, assessmentRecordsRetained, responseDays, asOf }) => {
    ensure(responseDays > 0, "response period must be configured from the applicable law/policy");
    const due = new Date(Date.parse(r.receivedOn) + responseDays * 86400000)
      .toISOString()
      .slice(0, 10);
    const left = Math.floor((Date.parse(due) - Date.parse(asOf)) / 86400000);
    const blockers: string[] = [];
    if (!r.subjectVerified) blockers.push("verify the requester identity first");
    const h: string[] = [];
    if (r.type === "access")
      h.push("export the learner's own portfolio metadata via a minimised export");
    if (r.type === "correction")
      h.push("apply via POE-ID-012 correction with history; assessment decisions are not edited");
    if (r.type === "deletion") {
      if (legalHold) blockers.push("legal hold prevents deletion");
      if (assessmentRecordsRetained)
        blockers.push(
          "assessment records must be retained under the retention schedule; offer restriction rather than deletion",
        );
      h.push("route through POE-SEC-024 disposal approval");
    }
    return {
      dueOn: due,
      daysLeft: left,
      overdue: left < 0 && ["received", "in_progress"].includes(r.status),
      handling: h,
      blockers,
    };
  },
);
