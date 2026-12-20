import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    policy: {
      id: string;
      recordClass: string;
      retentionYears: number;
      basis: string;
      disposalApprovalRoles: string[];
      legalHoldOverrides: boolean;
      sourceReference: string;
    }[];
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-ADM-010",
    name: "Configure retention policies",
    roles: ["institution_admin", "qa_officer", "registrar"],
  },
  ({ policy }) => {
    const p = new Problems();
    const classes = new Set<string>();
    for (const x of policy) {
      p.check(!classes.has(x.recordClass), `duplicate record class ${x.recordClass}`);
      classes.add(x.recordClass);
      p.check(
        x.retentionYears >= 1 && x.retentionYears <= 100,
        `${x.recordClass}: retention 1-100 years (value must be confirmed against the applicable law/awarding-body rule)`,
      );
      p.check(
        x.basis.trim().length >= 10 && x.sourceReference.trim().length > 0,
        `${x.recordClass}: state the legal/policy basis and source`,
      );
      p.check(
        x.disposalApprovalRoles.length >= 1,
        `${x.recordClass}: disposal needs at least one approving role`,
      );
      p.check(x.legalHoldOverrides, `${x.recordClass}: legal holds must override disposal`);
    }
    return { valid: p.ok, problems: p.list };
  },
);
