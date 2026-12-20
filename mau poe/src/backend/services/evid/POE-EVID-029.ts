import { defineService } from "../../core/service";
import { words } from "../../core/validate";
const NEED: Record<string, string[]> = {
  practical: ["activity", "location", "purpose", "toolsOrMethods"],
  project: ["activity", "brief", "role", "outcome"],
  workplace: ["activity", "employer", "supervisor", "task"],
  simulation: ["activity", "scenario", "role", "platformActivityId"],
  written: ["activity", "assessmentTask", "conditions"],
};
export default defineService<
  { kind: keyof typeof NEED | string; context: Record<string, string | undefined> },
  { valid: boolean; missing: string[]; thin: string[] }
>(
  { code: "POE-EVID-029", name: "Record the relevant activity and context", roles: "any" },
  ({ kind, context }) => {
    const need = NEED[kind];
    if (!need) return { valid: false, missing: [`unknown evidence kind '${kind}'`], thin: [] };
    const missing = need.filter((k) => !(context[k] ?? "").trim());
    const thin = need.filter(
      (k) =>
        !missing.includes(k) &&
        ["activity", "purpose", "brief", "scenario", "outcome"].includes(k) &&
        words(context[k]) < 5,
    );
    return { valid: !missing.length && !thin.length, missing, thin };
  },
);
