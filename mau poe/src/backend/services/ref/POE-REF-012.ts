import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    aiPolicy: "prohibited" | "permitted_with_disclosure" | "permitted";
    disclosure?: {
      used: boolean;
      tool?: string;
      purpose?: string;
      percentAssisted?: "none" | "minor" | "substantial";
    };
    kind: "reflection" | "practical_record" | "written_work";
  },
  { valid: boolean; problems: string[]; label: string; mayEvidencePractical: boolean }
>(
  {
    code: "POE-REF-012",
    name: "Distinguish learner-authored content from AI assistance",
    roles: "any",
    covers: ["POE-REF-013", "POE-REF-014"],
  },
  ({ aiPolicy, disclosure, kind }) => {
    const p: string[] = [];
    ensure(
      disclosure !== undefined || aiPolicy === "permitted",
      "a disclosure declaration is required",
    );
    if (disclosure?.used) {
      if (aiPolicy === "prohibited") p.push("AI assistance is prohibited for this assessment");
      if (!disclosure.tool?.trim() || !disclosure.purpose?.trim())
        p.push("disclosure must name the tool and purpose");
    }
    return {
      valid: !p.length,
      problems: p,
      label: disclosure?.used
        ? `AI-assisted (${disclosure.percentAssisted ?? "unspecified"})`
        : "learner-authored",
      mayEvidencePractical: kind !== "practical_record" || !disclosure?.used,
    };
  },
);
