import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
// Soft-constraint optimiser layered on the exact hard-constraint solver AUT-201: start from a feasible timetable, then improve it by
// simulated annealing over single-session moves that can never break a hard rule. The best timetable seen is returned (never worse than the start).
const ROOMS = [
  { name: "R101", capacity: 40, type: "lecture", building: "Main" },
  { name: "R102", capacity: 25, type: "lecture", building: "Main" },
  { name: "LAB1", capacity: 40, type: "lab", building: "Tech" },
  { name: "LAB2", capacity: 30, type: "lab", building: "Tech" },
];
const SESS = [
  { id: "S1", unit: "Networking", lecturer: "Otieno", group: "ICT-1", roomType: "lab", count: 2 },
  {
    id: "S2",
    unit: "Databases",
    lecturer: "Wanjiru",
    group: "ICT-1",
    roomType: "lecture",
    count: 2,
  },
  { id: "S3", unit: "Networking", lecturer: "Otieno", group: "ICT-2", roomType: "lab", count: 2 },
  { id: "S4", unit: "Maths", lecturer: "Hassan", group: "ICT-1", roomType: "lecture", count: 2 },
  { id: "S5", unit: "Maths", lecturer: "Hassan", group: "ICT-2", roomType: "lecture", count: 2 },
  {
    id: "S6",
    unit: "Workshop practice",
    lecturer: "Njeri",
    group: "ENG-1",
    roomType: "lab",
    count: 2,
  },
  {
    id: "S7",
    unit: "Databases",
    lecturer: "Wanjiru",
    group: "ICT-2",
    roomType: "lecture",
    count: 2,
  },
];
export const softCost = (placed, rooms, w, prefs) => {
  const bld = Object.fromEntries(rooms.map((r) => [r.name, r.building || r.name])),
    c = { groupGaps: 0, lecturerGaps: 0, travel: 0, lecturerPrefs: 0, lateEarly: 0 };
  const by = (k) => {
    const m = {};
    for (const p of placed) (m[p[k] + "|" + p.day] ||= []).push(p);
    return m;
  };
  for (const [k, list] of Object.entries(by("group"))) {
    const per = list.map((x) => x.period).sort((a, b) => a - b);
    c.groupGaps += per.at(-1) - per[0] + 1 - per.length;
    list.sort((a, b) => a.period - b.period);
    for (let q = 1; q < list.length; q++)
      if (list[q].period === list[q - 1].period + 1 && bld[list[q].room] !== bld[list[q - 1].room])
        c.travel++;
  }
  for (const [k, list] of Object.entries(by("lecturer"))) {
    const per = list.map((x) => x.period).sort((a, b) => a - b);
    c.lecturerGaps += per.at(-1) - per[0] + 1 - per.length;
    list.sort((a, b) => a.period - b.period);
    for (let q = 1; q < list.length; q++)
      if (list[q].period === list[q - 1].period + 1 && bld[list[q].room] !== bld[list[q - 1].room])
        c.travel++;
  }
  for (const p of placed) {
    const pr = prefs[p.lecturer];
    if (pr) {
      if ((pr.avoidDays || []).includes(p.day)) c.lecturerPrefs += 2;
      if ((pr.avoidPeriods || []).includes(p.period)) c.lecturerPrefs += 1;
      if (pr.preferDays?.length && !pr.preferDays.includes(p.day)) c.lecturerPrefs += 1;
    }
    if (p.period === 1 || p.period === w.lastPeriod) c.lateEarly += 0.5;
  }
  const total =
    c.groupGaps * w.gap +
    c.lecturerGaps * w.lecturerGap +
    c.travel * w.travel +
    c.lecturerPrefs * w.pref +
    c.lateEarly * w.edge;
  return {
    total: round(total, 3),
    ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, round(v, 2)])),
  };
};
// Independent hard-constraint audit (used on the final answer; also exported for tests).
export const hardViolations = (placed, i) => {
  const v = [],
    seen = (k, label) => {
      const m = {};
      for (const p of placed) {
        const key = k(p);
        if (m[key]) v.push(`${label} clash: ${p.session} vs ${m[key].session}`);
        m[key] = p;
      }
    };
  seen((p) => `${p.lecturer}|${p.day}|${p.period}`, "lecturer");
  seen((p) => `${p.group}|${p.day}|${p.period}`, "group");
  seen((p) => `${p.room}|${p.day}|${p.period}`, "room");
  const days = {},
    ids = {};
  for (const p of placed) {
    const room = i.rooms.find((r) => r.name === p.room),
      s = i.sessions.find((x) => x.id === p.session.split("#")[0]);
    if (!room || room.type !== s.roomType || room.capacity < i.groups[p.group])
      v.push(`room ${p.room} unsuitable for ${p.session}`);
    if ((i.blocked[p.lecturer] || []).includes(`${p.day}:${p.period}`))
      v.push(`${p.lecturer} blocked at ${p.day}:${p.period}`);
    if (p.period < 1 || p.period > i.periods || !i.days.includes(p.day))
      v.push(`${p.session} outside the grid`);
    days[p.group + p.day] = (days[p.group + p.day] || 0) + 1;
    if (days[p.group + p.day] > i.maxPerGroupPerDay)
      v.push(`${p.group} over daily load on ${p.day}`);
    const k = s.id + p.day;
    if (ids[k]) v.push(`${s.id} twice on ${p.day}`);
    ids[k] = 1;
  }
  return v;
};
export default svc({
  id: "AUT-302",
  lab: "AUTLAB",
  title:
    "Timetable soft constraints: gaps, building travel and lecturer preferences by simulated annealing",
  summary:
    "Takes the clash-free timetable from the exact solver (AUT-201) and optimises the preferences it cannot express: idle gaps for groups and lecturers, walking between buildings between back-to-back classes, lecturer avoid/prefer days and periods, and early/late slots. Local search (simulated annealing, seeded and reproducible) only proposes moves that keep every hard rule, tracks the best timetable seen, reports the cost before and after by term and re-audits the result for clashes, room fit, blocked slots and daily load.",
  actor: "admin",
  stateful: true,
  fields: [
    f("days", "json", ["Mon", "Tue", "Wed", "Thu", "Fri"]),
    f("periods", "number", 6),
    f("maxPerGroupPerDay", "number", 4),
    f("rooms", "json", ROOMS),
    f("groups", "json", { "ICT-1": 35, "ICT-2": 28, "ENG-1": 22 }),
    f("sessions", "json", SESS),
    f("blocked", "json", { Otieno: ["Mon:1", "Mon:2"], Hassan: ["Fri:5", "Fri:6"] }),
    f("weights", "json", { gap: 3, lecturerGap: 1, travel: 4, pref: 2, edge: 0.5 }),
    f("lecturerPrefs", "json", {
      Otieno: { avoidDays: ["Wed"], preferPeriods: [] },
      Wanjiru: { avoidPeriods: [1] },
    }),
    f("iterations", "number", 12000),
    f("seed", "number", 11),
    f("save", "text", "no", "publish result", ["no", "yes"]),
  ],
  async run(i, ctx) {
    need(i.iterations >= 0 && i.iterations <= 300000, "iterations 0-300000");
    const w = {
      gap: 3,
      lecturerGap: 1,
      travel: 4,
      pref: 2,
      edge: 0.5,
      ...i.weights,
      lastPeriod: i.periods,
    };
    const exact = ctx.registry.get("AUT-201");
    need(exact, "AUT-201 (hard-constraint solver) is required");
    const base = await exact.run(
      {
        days: i.days,
        periods: i.periods,
        maxPerGroupPerDay: i.maxPerGroupPerDay,
        rooms: i.rooms,
        groups: i.groups,
        sessions: i.sessions,
        blocked: i.blocked,
        save: "no",
      },
      ctx,
    );
    if (!base.feasible)
      return {
        feasible: false,
        reason: base.reason,
        hint: base.hint,
        note: "Soft preferences can only be optimised once the hard constraints are satisfiable.",
      };
    let cur = base.placed.map((p) => ({ ...p })),
      curC = softCost(cur, i.rooms, w, i.lecturerPrefs).total;
    const startCost = softCost(cur, i.rooms, w, i.lecturerPrefs),
      r = rng(`aut302:${i.seed}`);
    const sOf = (p) => i.sessions.find((x) => x.id === p.session.split("#")[0]),
      okRooms = (p) =>
        i.rooms.filter((q) => q.type === sOf(p).roomType && q.capacity >= i.groups[p.group]);
    const feasibleMove = (x, day, per, room) => {
      const sid = x.session.split("#")[0];
      if ((i.blocked[x.lecturer] || []).includes(`${day}:${per}`)) return false;
      let load = 0;
      for (const p of cur) {
        if (p === x) continue;
        if (
          p.day === day &&
          p.period === per &&
          (p.lecturer === x.lecturer || p.group === x.group || p.room === room)
        )
          return false;
        if (p.session.split("#")[0] === sid && p.day === day) return false;
        if (p.group === x.group && p.day === day) load++;
      }
      return load + 1 <= i.maxPerGroupPerDay;
    };
    let best = cur.map((p) => ({ ...p })),
      bestC = curC,
      accepted = 0,
      tried = 0;
    const T0 = Math.max(1, curC / 6 || 1),
      T1 = 0.02;
    for (let it = 0; it < i.iterations && cur.length; it++) {
      const T = T0 * (T1 / T0) ** (it / i.iterations),
        x = cur[Math.floor(r() * cur.length)],
        day = r.pick(i.days),
        per = 1 + Math.floor(r() * i.periods),
        room = r.pick(okRooms(x)).name;
      if (day === x.day && per === x.period && room === x.room) continue;
      if (!feasibleMove(x, day, per, room)) continue;
      tried++;
      const old = { day: x.day, period: x.period, room: x.room };
      x.day = day;
      x.period = per;
      x.room = room;
      const c = softCost(cur, i.rooms, w, i.lecturerPrefs).total;
      if (c <= curC || r() < Math.exp((curC - c) / T)) {
        curC = c;
        accepted++;
        if (c < bestC) {
          bestC = c;
          best = cur.map((p) => ({ ...p }));
        }
      } else {
        x.day = old.day;
        x.period = old.period;
        x.room = old.room;
      }
    }
    const endCost = softCost(best, i.rooms, w, i.lecturerPrefs),
      violations = hardViolations(best, i);
    need(!violations.length, `internal error: optimiser broke hard constraints: ${violations[0]}`);
    const grid = (key) =>
      Object.fromEntries(
        [...new Set(best.map((p) => p[key]))].map((k) => [
          k,
          Object.fromEntries(
            i.days.map((d) => [
              d,
              Array.from({ length: i.periods }, (_, q) => {
                const h = best.find((p) => p[key] === k && p.day === d && p.period === q + 1);
                return h ? `${h.unit} (${key === "group" ? h.lecturer : h.group}) ${h.room}` : "";
              }),
            ]),
          ),
        ]),
      );
    if (i.save === "yes") {
      ctx.sys.put("timetable", {
        savedAt: ctx.now().toISOString(),
        days: i.days,
        periods: i.periods,
        placed: best,
        groups: grid("group"),
        optimised: true,
      });
      ctx.audit("timetable.save", "AUT-302", { sessions: best.length, cost: endCost.total });
    }
    return {
      feasible: true,
      sessions: best.length,
      costBefore: startCost,
      costAfter: endCost,
      improvementPct: startCost.total
        ? round(((startCost.total - endCost.total) / startCost.total) * 100, 1)
        : 0,
      movesTried: tried,
      movesAccepted: accepted,
      hardViolations: 0,
      placed: best.sort((a, b) => a.day.localeCompare(b.day) || a.period - b.period),
      groupTimetables: grid("group"),
      lecturerTimetables: grid("lecturer"),
      saved: i.save === "yes",
      note: "Annealing is a heuristic: it returns a good timetable, not a proven optimum. Hard constraints are exact (AUT-201) and re-audited after optimisation.",
    };
  },
});
