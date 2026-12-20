import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    elements: Array<{ code: string }>;
    criteria: Array<{ code: string; elementCode: string; text: string }>;
  },
  { valid: boolean; problems: string[]; perElement: Record<string, number> }
>(
  {
    code: "POE-MAP-007",
    name: "Maintain performance criteria",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ elements, criteria }) => {
    const p = new Problems();
    const el = new Set(elements.map((e) => e.code));
    const seen = new Set<string>();
    const per: Record<string, number> = {};
    for (const c of criteria) {
      p.check(!seen.has(c.code), `duplicate criterion ${c.code}`);
      seen.add(c.code);
      p.check(el.has(c.elementCode), `${c.code}: unknown element ${c.elementCode}`);
      p.check(
        c.code.startsWith(c.elementCode + "."),
        `${c.code}: code must be prefixed by element ${c.elementCode}.`,
      );
      p.check(words(c.text) >= 4, `${c.code}: statement too short`);
      per[c.elementCode] = (per[c.elementCode] ?? 0) + 1;
    }
    for (const e of elements) p.check((per[e.code] ?? 0) > 0, `element ${e.code} has no criteria`);
    for (const [e, n] of Object.entries(per)) {
      const nums = criteria
        .filter((c) => c.elementCode === e)
        .map((c) => Number(c.code.split(".")[1]))
        .sort((a, b) => a - b);
      nums.forEach((x, i) => p.check(x === i + 1, `element ${e}: numbering gap near ${e}.${x}`));
      void n;
    }
    return { valid: p.ok, problems: Array.from(new Set(p.list)), perElement: per };
  },
);
