import { defineService, ensure } from "../../core/service";
export interface In {
  template: { fields: Array<{ key: string; label: string; required?: boolean }> };
  data: Record<string, string | undefined>;
  bodyLabel?: string;
}
export default defineService<
  In,
  { title: string; rows: Array<{ label: string; value: string }>; missing: string[] }
>(
  { code: "POE-ID-009", name: "Generate a configurable portfolio title page", roles: "any" },
  ({ template, data, bodyLabel }) => {
    ensure(template.fields.length > 0, "title page template has no fields");
    const missing = template.fields
      .filter((f) => f.required && !data[f.key]?.trim())
      .map((f) => f.key);
    return {
      title: `${bodyLabel ?? "Portfolio of Evidence"}${data.qualification ? " - " + data.qualification : ""}`,
      rows: template.fields.map((f) => ({ label: f.label, value: data[f.key]?.trim() || "-" })),
      missing,
    };
  },
);
