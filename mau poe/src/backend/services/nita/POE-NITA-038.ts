import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    template: {
      id: string;
      columns: Array<{ header: string; source: string }>;
      redactionProfile?: string;
    };
    availableFields: string[];
    sensitiveFields: string[];
  },
  { valid: boolean; problems: string[]; sensitiveIncluded: string[] }
>(
  {
    code: "POE-NITA-038",
    name: "Support NITA-specific evidence export templates",
    roles: ["qa_officer", "registrar", "institution_admin"],
  },
  ({ template: t, availableFields, sensitiveFields }) => {
    const p = new Problems();
    const heads = new Set<string>();
    for (const c of t.columns) {
      p.check(
        availableFields.includes(c.source),
        `column '${c.header}' uses unknown field '${c.source}'`,
      );
      p.check(!heads.has(c.header), `duplicate header ${c.header}`);
      heads.add(c.header);
    }
    const sens = t.columns.filter((c) => sensitiveFields.includes(c.source)).map((c) => c.source);
    p.check(
      !sens.length || !!t.redactionProfile,
      `sensitive fields (${sens.join(", ")}) require a redaction profile`,
    );
    p.check(t.columns.length > 0, "template has no columns");
    return { valid: p.ok, problems: p.list, sensitiveIncluded: sens };
  },
);
