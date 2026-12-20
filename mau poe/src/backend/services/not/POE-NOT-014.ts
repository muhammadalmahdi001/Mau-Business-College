import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    template: { id: string; subject: string; body: string; allowedVars: string[] };
    vars: Record<string, string>;
  },
  { subject: string; body: string }
>(
  { code: "POE-NOT-014", name: "Support configurable notification templates", roles: "any" },
  ({ template: t, vars }) => {
    const used = [
      ...new Set([...(t.subject + t.body).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])),
    ];
    const bad = used.filter((u) => !t.allowedVars.includes(u));
    ensure(!bad.length, `template uses unapproved variables: ${bad.join(", ")}`);
    const miss = used.filter((u) => vars[u] === undefined);
    ensure(!miss.length, `missing values: ${miss.join(", ")}`);
    const fill = (s: string) =>
      s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k].replace(/[\r\n]+/g, " "));
    return { subject: fill(t.subject), body: fill(t.body) };
  },
);
