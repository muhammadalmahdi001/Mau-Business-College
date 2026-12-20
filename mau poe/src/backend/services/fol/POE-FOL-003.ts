import { defineService } from "../../core/service";
export default defineService<
  { sections: Array<{ title: string; level: 1 | 2 | 3; page: number }> },
  Array<{ number: string; title: string; page: number; level: number }>
>({ code: "POE-FOL-003", name: "Generate a table of contents", roles: "any" }, ({ sections }) => {
  const c = [0, 0, 0];
  return sections.map((s) => {
    c[s.level - 1]++;
    for (let i = s.level; i < 3; i++) c[i] = 0;
    return { number: c.slice(0, s.level).join("."), title: s.title, page: s.page, level: s.level };
  });
});
