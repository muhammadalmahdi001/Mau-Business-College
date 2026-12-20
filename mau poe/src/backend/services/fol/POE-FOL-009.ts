import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    template: {
      id: string;
      sections: Array<{
        key: string;
        title: string;
        order: number;
        mandatory: boolean;
        kind: "cover" | "toc" | "unit" | "index" | "declaration" | "appendix" | "free";
      }>;
    };
    requiredKinds?: string[];
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-FOL-009",
    name: "Support configurable folio templates",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ template, requiredKinds = ["cover", "index", "declaration"] }) => {
    const p = new Problems();
    const keys = new Set<string>();
    const orders = new Set<number>();
    for (const s of template.sections) {
      p.check(/^[a-z][a-z0-9_]{1,30}$/.test(s.key), `${s.key}: key must be lower_snake_case`);
      p.check(!keys.has(s.key), `duplicate key ${s.key}`);
      keys.add(s.key);
      p.check(!orders.has(s.order), `duplicate order ${s.order}`);
      orders.add(s.order);
      p.check(s.title.trim().length > 1, `${s.key}: title required`);
    }
    for (const k of requiredKinds)
      p.check(
        template.sections.some((s) => s.kind === k && s.mandatory),
        `template needs a mandatory '${k}' section`,
      );
    const cover = template.sections.find((s) => s.kind === "cover");
    const minOrder = Math.min(...template.sections.map((s) => s.order));
    p.check(!cover || cover.order === minOrder, "cover must be first");
    return { valid: p.ok, problems: p.list };
  },
);
