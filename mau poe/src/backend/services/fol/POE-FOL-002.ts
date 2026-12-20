import { defineService } from "../../core/service";
export default defineService<
  {
    template: {
      showPhoto: boolean;
      fields: Array<{ key: string; label: string; required?: boolean; sensitive?: boolean }>;
    };
    data: Record<string, string | undefined>;
    audience: "learner" | "assessor" | "external";
  },
  { lines: Array<{ label: string; value: string }>; missing: string[]; photoIncluded: boolean }
>(
  { code: "POE-FOL-002", name: "Generate a configurable cover page", roles: "any" },
  ({ template, data, audience }) => {
    const visible = template.fields.filter((f) => audience !== "external" || !f.sensitive);
    return {
      lines: visible.map((f) => ({ label: f.label, value: data[f.key]?.trim() || "-" })),
      missing: visible.filter((f) => f.required && !data[f.key]?.trim()).map((f) => f.key),
      photoIncluded: template.showPhoto && audience !== "external" && !!data.photoRef,
    };
  },
);
