import { defineService, ensure } from "../../core/service";
export default defineService<
  { existing: string[]; add?: string[]; remove?: string[]; maxTags?: number },
  { tags: string[]; rejected: string[] }
>(
  {
    code: "POE-EVID-047",
    name: "Support evidence tagging",
    roles: ["student", "trainer", "internal_assessor"],
  },
  ({ existing, add = [], remove = [], maxTags = 12 }) => {
    const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, "-");
    const rejected: string[] = [];
    const rm = new Set(remove.map(norm));
    const set = new Set(existing.map(norm).filter((t) => !rm.has(t)));
    for (const t of add.map(norm)) {
      if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(t)) rejected.push(t);
      else set.add(t);
    }
    ensure(set.size <= maxTags, `at most ${maxTags} tags`);
    return { tags: [...set].sort(), rejected };
  },
);
