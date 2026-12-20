import { defineService } from "../../core/service";
export interface Existing {
  programmeId: string;
  qualificationId: string;
  state: string;
  purpose?: string;
}
export default defineService<
  {
    existing: Existing[];
    request: { programmeId: string; qualificationId: string; purpose?: string };
    rules: { allowMultiple: boolean; maxOpen: number; distinctPurposes: boolean };
  },
  { allowed: boolean; reason: string; openCount: number }
>(
  {
    code: "POE-CORE-002",
    name: "Support multiple portfolios per learner when required by programme or assessment rules",
    roles: ["programme_coordinator", "registrar", "institution_admin"],
  },
  ({ existing, request, rules }) => {
    const open = existing.filter((e) => !["archived", "withdrawn"].includes(e.state));
    const same = open.filter(
      (e) => e.programmeId === request.programmeId && e.qualificationId === request.qualificationId,
    );
    if (!rules.allowMultiple && same.length)
      return {
        allowed: false,
        reason: "an open portfolio already exists for this programme and qualification",
        openCount: open.length,
      };
    if (open.length >= rules.maxOpen)
      return {
        allowed: false,
        reason: `learner already has ${open.length} open portfolios (max ${rules.maxOpen})`,
        openCount: open.length,
      };
    if (
      rules.allowMultiple &&
      rules.distinctPurposes &&
      same.some((e) => (e.purpose ?? "") === (request.purpose ?? ""))
    )
      return {
        allowed: false,
        reason: "another open portfolio already serves this purpose",
        openCount: open.length,
      };
    return { allowed: true, reason: "ok", openCount: open.length };
  },
);
