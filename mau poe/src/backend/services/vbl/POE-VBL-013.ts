import { defineService } from "../../core/service";
export default defineService<
  {
    source: {
      system: string;
      activityId: string;
      learnerId: string;
      completedAt: string;
      version?: string;
    };
    idPattern: string;
    knownSystems: string[];
  },
  { valid: boolean; problems: string[]; canonicalId: string }
>(
  {
    code: "POE-VBL-013",
    name: "Record the source activity and its unique identifier",
    roles: "any",
  },
  ({ source: s, idPattern, knownSystems }) => {
    const p: string[] = [];
    if (!knownSystems.includes(s.system)) p.push("unknown source system");
    if (!new RegExp(idPattern).test(s.activityId))
      p.push("activity identifier does not match the expected pattern");
    if (isNaN(Date.parse(s.completedAt))) p.push("completion time invalid");
    return {
      valid: !p.length,
      problems: p,
      canonicalId: `${s.system}:${s.activityId}:${s.learnerId}${s.version ? "@" + s.version : ""}`,
    };
  },
);
