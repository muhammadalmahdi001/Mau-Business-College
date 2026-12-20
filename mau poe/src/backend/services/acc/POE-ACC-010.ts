import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    options: Array<{
      key: string;
      label: string;
      kind:
        | "extra_time"
        | "alternative_format"
        | "assistive_technology"
        | "scribe"
        | "rest_breaks"
        | "language_support";
      requiresApproval: boolean;
      alteresStandard: boolean;
      defaultExtraTimePct?: number;
      maxExtraTimePct?: number;
    }>;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-ACC-010",
    name: "Configure evidence-submission accommodations",
    roles: ["institution_admin", "qa_officer", "programme_coordinator"],
  },
  ({ options }) => {
    const p = new Problems();
    const keys = new Set<string>();
    for (const o of options) {
      p.check(!keys.has(o.key), `duplicate key ${o.key}`);
      keys.add(o.key);
      p.check(
        !o.alteresStandard,
        `${o.key}: an accommodation must never alter the competency standard`,
      );
      p.check(o.requiresApproval, `${o.key}: accommodations must require approval`);
      if (o.kind === "extra_time")
        p.check(
          (o.maxExtraTimePct ?? 0) >= (o.defaultExtraTimePct ?? 0) &&
            (o.maxExtraTimePct ?? 0) > 0 &&
            (o.maxExtraTimePct ?? 0) <= 100,
          `${o.key}: extra time bounds invalid`,
        );
    }
    return { valid: p.ok, problems: p.list };
  },
);
