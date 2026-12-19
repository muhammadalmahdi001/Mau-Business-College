import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "ATT-105",
  lab: "ATTLAB",
  title: "Stable student-to-host placement matching (Gale-Shapley)",
  summary:
    "Matches students to host organisations from ranked preferences and host capacities using the student-proposing Gale-Shapley algorithm, producing a stable placement, rank satisfaction statistics and verifying that no blocking pair exists.",
  fields: [
    f("students", "json", {
      Amina: ["Bank", "Hospital", "Factory"],
      Brian: ["Bank", "Factory", "Hospital"],
      Chao: ["Hospital", "Bank", "Factory"],
      Dee: ["Bank", "Hospital", "Factory"],
      Eli: ["Factory", "Bank", "Hospital"],
    }),
    f("hosts", "json", {
      Bank: { capacity: 2, prefers: ["Chao", "Amina", "Dee", "Brian", "Eli"] },
      Hospital: { capacity: 1, prefers: ["Amina", "Chao", "Dee", "Eli", "Brian"] },
      Factory: { capacity: 2, prefers: ["Eli", "Brian", "Dee", "Amina", "Chao"] },
    }),
  ],
  run(i) {
    const S = Object.keys(i.students),
      H = i.hosts;
    need(
      Object.values(H).reduce((a, h) => a + h.capacity, 0) >= S.length,
      "total host capacity is less than the number of students",
    );
    for (const [h, v] of Object.entries(H))
      for (const s of S) need(v.prefers.includes(s), `${h} does not rank ${s}`);
    const next = Object.fromEntries(S.map((s) => [s, 0])),
      held = Object.fromEntries(Object.keys(H).map((h) => [h, []])),
      free = [...S],
      rank = (h, s) => H[h].prefers.indexOf(s);
    let steps = 0;
    while (free.length) {
      const s = free.shift();
      if (next[s] >= i.students[s].length) continue;
      const h = i.students[s][next[s]++];
      need(H[h], `unknown host ${h}`);
      steps++;
      held[h].push(s);
      held[h].sort((a, b) => rank(h, a) - rank(h, b));
      if (held[h].length > H[h].capacity) free.push(held[h].pop());
    }
    const match = {};
    for (const [h, l] of Object.entries(held)) l.forEach((s) => (match[s] = h));
    const blocking = [];
    for (const s of S)
      for (const h of Object.keys(H)) {
        const cur = match[s],
          prefersH = cur === undefined || i.students[s].indexOf(h) < i.students[s].indexOf(cur);
        if (!prefersH || cur === h || i.students[s].indexOf(h) < 0) continue;
        const hAccepts =
          held[h].length < H[h].capacity || held[h].some((x) => rank(h, s) < rank(h, x));
        if (hAccepts) blocking.push([s, h]);
      }
    const ranks = S.filter((s) => match[s]).map((s) => i.students[s].indexOf(match[s]) + 1);
    return {
      placements: S.map((s) => ({
        student: s,
        host: match[s] ?? null,
        preferenceRank: match[s] ? i.students[s].indexOf(match[s]) + 1 : null,
      })),
      unplaced: S.filter((s) => !match[s]),
      hostLoad: Object.fromEntries(
        Object.entries(held).map(([h, l]) => [h, `${l.length}/${H[h].capacity}: ${l.join(", ")}`]),
      ),
      firstChoiceCount: ranks.filter((r) => r === 1).length,
      averageRank: ranks.length
        ? Math.round((ranks.reduce((a, b) => a + b, 0) / ranks.length) * 100) / 100
        : null,
      proposals: steps,
      stable: blocking.length === 0,
      blockingPairs: blocking,
      property:
        "Student-proposing Gale-Shapley gives the stable matching that is best for every student among all stable matchings.",
    };
  },
});
