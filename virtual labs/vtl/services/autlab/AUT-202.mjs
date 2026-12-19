import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
export default svc({
  id: "AUT-202",
  lab: "AUTLAB",
  title: "Exam seating planner: adjacency-safe seat allocation, hall maps & invigilator ratio",
  summary:
    "Allocates candidates to seats across halls so that no two neighbours (left, right, front, back and optionally diagonal) sit the same paper, skips seats you mark broken, keeps each paper's candidates in ID order for registration, computes invigilators needed at a set ratio and returns hall maps plus a candidate-to-seat register.",
  actor: "admin",
  untested:
    "the dedicated seating.html hall-map page (seating.js) was written but not opened in a browser: no browser was available in the build environment. The allocation logic itself is covered by node tests.",
  fields: [
    f("halls", "json", [
      { name: "Main Hall", rows: 6, cols: 8, broken: ["A1"] },
      { name: "Lab Annex", rows: 4, cols: 6, broken: [] },
    ]),
    f("candidates", "json", []),
    f("diagonal", "text", "yes", "diagonals count as adjacent", ["yes", "no"]),
    f("invigilatorRatio", "number", 30),
    f("seed", "text", "seat-1"),
  ],
  run(i) {
    let C = i.candidates;
    if (!Array.isArray(C) || !C.length) {
      C = [];
      let n = 1;
      for (const [u, k] of [
        ["Networking", 14],
        ["Databases", 12],
        ["Maths", 12],
        ["Workshop", 6],
      ])
        for (let q = 0; q < k; q++) C.push({ id: `S${String(n++).padStart(3, "0")}`, unit: u });
    }
    need(
      C.every((c) => c.id && c.unit) && new Set(C.map((c) => c.id)).size === C.length,
      "unique candidate ids, each with a unit",
    );
    const seats = [];
    for (const h of i.halls) {
      need(
        h.rows >= 1 && h.rows <= 26 && h.cols >= 1 && h.cols <= 40,
        `${h.name}: rows 1-26, cols 1-40`,
      );
      for (let r = 0; r < h.rows; r++)
        for (let c = 0; c < h.cols; c++) {
          const id = String.fromCharCode(65 + r) + (c + 1);
          if (!(h.broken || []).includes(id)) seats.push({ hall: h.name, r, c, id });
        }
    }
    need(seats.length >= C.length, `only ${seats.length} usable seats for ${C.length} candidates`);
    const byUnit = {};
    for (const c of C) (byUnit[c.unit] ||= []).push(c);
    for (const u of Object.values(byUnit)) u.sort((a, b) => a.id.localeCompare(b.id));
    const nb =
        i.diagonal === "yes"
          ? [
              [-1, -1],
              [-1, 0],
              [-1, 1],
              [0, -1],
              [0, 1],
              [1, -1],
              [1, 0],
              [1, 1],
            ]
          : [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ],
      order = Object.keys(byUnit).sort((a, b) => byUnit[b].length - byUnit[a].length);
    // Greedy placement repeated with different random tie-breaks; the attempt that seats the most candidates wins (deterministic for a given seed).
    const attempt = (n) => {
      const rnd = rng(i.seed + ":" + n),
        grid = {},
        get = (h, r, c) => grid[`${h}|${r}|${c}`],
        queues = Object.fromEntries(order.map((u) => [u, [...byUnit[u]]])),
        placed = [];
      for (const s of seats) {
        const near = new Set(
          nb.map(([dr, dc]) => get(s.hall, s.r + dr, s.c + dc)?.unit).filter(Boolean),
        );
        const ok = order.filter((u) => queues[u].length && !near.has(u));
        if (!ok.length) continue;
        const pick =
          n === 0
            ? ok.sort((a, b) => queues[b].length - queues[a].length)[0]
            : ok.sort((a, b) => queues[b].length - queues[a].length + (rnd() - 0.5) * 3)[0];
        const c = queues[pick].shift();
        grid[`${s.hall}|${s.r}|${s.c}`] = c;
        placed.push({ candidate: c.id, unit: c.unit, hall: s.hall, seat: s.id });
      }
      return { placed, grid, queues, get };
    };
    let best = attempt(0),
      tries = 1;
    for (; tries < 300 && best.placed.length < C.length; tries++) {
      const a = attempt(tries);
      if (a.placed.length > best.placed.length) best = a;
    }
    const { placed, get } = best,
      unplaced = order.flatMap((u) => best.queues[u].map((c) => c.id)),
      clashes = placed.filter((p) => {
        const s = seats.find((x) => x.hall === p.hall && x.id === p.seat);
        return nb.some(([dr, dc]) => get(s.hall, s.r + dr, s.c + dc)?.unit === p.unit);
      }).length;
    const maps = i.halls.map((h) => ({
      hall: h.name,
      seatsUsable: seats.filter((s) => s.hall === h.name).length,
      occupied: placed.filter((p) => p.hall === h.name).length,
      map: Array.from({ length: h.rows }, (_, r) =>
        Array.from({ length: h.cols }, (_, c) => {
          const x = get(h.name, r, c);
          return (h.broken || []).includes(String.fromCharCode(65 + r) + (c + 1))
            ? "XX"
            : x
              ? x.id
              : "--";
        }).join(" "),
      ),
      invigilatorsNeeded: Math.max(
        1,
        Math.ceil(placed.filter((p) => p.hall === h.name).length / i.invigilatorRatio),
      ),
    }));
    return {
      candidates: C.length,
      placed: placed.length,
      unplaced,
      adjacentSameUnitClashes: clashes,
      allSeated: !unplaced.length,
      halls: maps,
      totalInvigilators: maps.reduce((a, m) => a + m.invigilatorsNeeded, 0),
      attemptsUsed: tries,
      seatingDensityPct: round((placed.length / seats.length) * 100, 1),
      papers: Object.fromEntries(order.map((u) => [u, byUnit[u].length])),
      register: placed.sort((a, b) => a.candidate.localeCompare(b.candidate)),
      note: unplaced.length
        ? "Some candidates could not be seated without breaking the adjacency rule: add a hall, relax diagonals or stagger papers."
        : "Greedy placement repeated with different tie-breaks keeps the best seating found. With diagonal adjacency, fewer than four papers can never fill a hall (every 2x2 block needs four different papers).",
    };
  },
});
