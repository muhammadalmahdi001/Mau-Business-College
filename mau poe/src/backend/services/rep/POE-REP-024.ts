import { defineService } from "../../core/service";
export default defineService<
  {
    rows: Array<{
      learnerId: string;
      programmeId: string;
      assessorId?: string;
      verifierId?: string;
      [k: string]: unknown;
    }>;
    scope: { programmeIds?: string[]; assessorOf?: boolean; verifierOf?: boolean; all?: boolean };
  },
  { rows: Array<Record<string, unknown>>; hidden: number }
>(
  { code: "POE-REP-024", name: "Apply row-level permissions to reports", roles: "any" },
  ({ rows, scope }, ctx) => {
    const a = ctx.actor;
    const priv =
      scope.all &&
      a.roles.some((r) => ["registrar", "institution_admin", "qa_officer", "auditor"].includes(r));
    const keep = rows.filter(
      (r) =>
        priv ||
        (a.roles.includes("student") && r.learnerId === a.id) ||
        (scope.assessorOf && r.assessorId === a.id) ||
        (scope.verifierOf && r.verifierId === a.id) ||
        (scope.programmeIds?.includes(r.programmeId) && a.roles.includes("programme_coordinator")),
    );
    return { rows: keep, hidden: rows.length - keep.length };
  },
);
