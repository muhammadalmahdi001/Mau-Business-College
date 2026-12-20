import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    supervisor: {
      name: string;
      title: string;
      employerId: string;
      email?: string;
      phone?: string;
      yearsInRole?: number;
      qualificationsSummary?: string;
    };
    employer: { id: string; approved: boolean; approvalRef?: string };
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-WORK-004",
    name: "Record workplace supervisor details",
    roles: ["programme_coordinator", "student", "attachment_supervisor"],
  },
  ({ supervisor: s, employer: e }) => {
    const p = new Problems();
    p.check(s.name.trim().split(/\s+/).length >= 2, "full name required");
    p.check(s.title.trim().length >= 3, "job title required");
    p.check(s.employerId === e.id, "supervisor belongs to a different employer");
    p.check(e.approved && !!e.approvalRef, "employer is not an approved placement provider");
    p.check(
      (!!s.email && /\S+@\S+\.\S+/.test(s.email)) ||
        (!!s.phone && /\+?\d[\d\s-]{7,}/.test(s.phone)),
      "a valid email or phone number is required",
    );
    p.check(
      (s.yearsInRole ?? 0) >= 1 || (s.qualificationsSummary ?? "").trim().length >= 10,
      "record experience or qualifications showing the supervisor is competent to supervise",
    );
    return { valid: p.ok, problems: p.list };
  },
);
