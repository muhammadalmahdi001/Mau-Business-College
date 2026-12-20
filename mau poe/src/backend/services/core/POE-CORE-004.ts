import { defineService, ensure } from "../../core/service";
export interface In {
  registrationNo: string;
  pattern?: string;
  existing?: Array<{ registrationNo: string; learnerId: string }>;
  learnerId: string;
}
/** Pattern is configurable per institution (ASSUMPTION: default MEASUR format AAA/123456/YY is a placeholder pending the real student registry). */
export default defineService<In, { normalised: string }>(
  {
    code: "POE-CORE-004",
    name: "Associate portfolios with student registration numbers",
    roles: ["registrar", "programme_coordinator", "institution_admin", "student", "trainer"],
  },
  (i) => {
    const n = (i.registrationNo ?? "").trim().toUpperCase();
    const re = new RegExp(i.pattern ?? "^[A-Z]{2,6}\\/\\d{3,8}\\/\\d{2,4}$");
    ensure(re.test(n), "registration number does not match configured pattern");
    const clash = i.existing?.find(
      (e) => e.registrationNo.toUpperCase() === n && e.learnerId !== i.learnerId,
    );
    ensure(!clash, "registration number already linked to a different learner");
    return { normalised: n };
  },
);
