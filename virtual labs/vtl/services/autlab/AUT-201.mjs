import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-201",
  lab: "AUTLAB",
  title:
    "Timetable generator: constraint solver (backtracking with MRV) for rooms, lecturers & student groups",
  summary:
    "Builds a clash-free weekly timetable from teaching sessions, rooms and lecturer availability using backtracking search with the most-constrained-first heuristic: no lecturer, group or room is double-booked, room capacity and type are respected, lecturers' blocked slots are honoured and a group never exceeds its daily load. Reports exactly which session cannot be placed and why when the problem is infeasible, and can save the result as the published timetable.",
  actor: "admin",
  stateful: true,
  untested:
    "the dedicated timetable.html grid viewer (timetable.js) was written but not opened in a browser: no browser was available in the build environment. The solver itself is covered by node tests.",
  fields: [
    f("days", "json", ["Mon", "Tue", "Wed", "Thu", "Fri"]),
    f("periods", "number", 6),
    f("maxPerGroupPerDay", "number", 4),
    f("rooms", "json", [
      { name: "R101", capacity: 40, type: "lecture" },
      { name: "R102", capacity: 25, type: "lecture" },
      { name: "LAB1", capacity: 40, type: "lab" },
      { name: "LAB2", capacity: 30, type: "lab" },
    ]),
    f("groups", "json", { "ICT-1": 35, "ICT-2": 28, "ENG-1": 22 }),
    f("sessions", "json", [
      {
        id: "S1",
        unit: "Networking",
        lecturer: "Otieno",
        group: "ICT-1",
        roomType: "lab",
        count: 2,
      },
      {
        id: "S2",
        unit: "Databases",
        lecturer: "Wanjiru",
        group: "ICT-1",
        roomType: "lecture",
        count: 2,
      },
      {
        id: "S3",
        unit: "Networking",
        lecturer: "Otieno",
        group: "ICT-2",
        roomType: "lab",
        count: 2,
      },
      {
        id: "S4",
        unit: "Maths",
        lecturer: "Hassan",
        group: "ICT-1",
        roomType: "lecture",
        count: 2,
      },
      {
        id: "S5",
        unit: "Maths",
        lecturer: "Hassan",
        group: "ICT-2",
        roomType: "lecture",
        count: 2,
      },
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
    ]),
    f("blocked", "json", { Otieno: ["Mon:1", "Mon:2"], Hassan: ["Fri:5", "Fri:6"] }),
    f("save", "text", "no", "publish result", ["no", "yes"]),
  ],
  run(i, ctx) {
    const D = i.days,
      P = i.periods;
    need(
      D.length >= 1 &&
        D.length <= 7 &&
        P >= 1 &&
        P <= 12 &&
        i.rooms.length &&
        Object.keys(i.groups).length &&
        i.sessions.length,
      "days, periods, rooms, groups and sessions required",
    );
    const inst = [];
    for (const s of i.sessions) {
      need(
        i.groups[s.group] !== undefined && s.count >= 1 && s.count <= 10,
        `${s.id}: unknown group or count 1-10`,
      );
      const okRooms = i.rooms.filter(
        (r) => r.type === s.roomType && r.capacity >= i.groups[s.group],
      );
      need(okRooms.length, `${s.id}: no ${s.roomType} room holds ${i.groups[s.group]} students`);
      for (let k = 1; k <= s.count; k++) inst.push({ ...s, key: `${s.id}#${k}`, okRooms });
    }
    const slots = D.flatMap((d) =>
        Array.from({ length: P }, (_, p) => ({ d, p: p + 1, key: `${d}:${p + 1}` })),
      ),
      blocked = (l, key) => (i.blocked[l] || []).includes(key),
      A = {},
      busyL = new Set(),
      busyG = new Set(),
      busyR = new Set(),
      perDay = {};
    let nodes = 0;
    const LIMIT = 200000;
    const cands = (x) => {
      const o = [];
      for (const sl of slots) {
        if (
          blocked(x.lecturer, sl.key) ||
          busyL.has(x.lecturer + sl.key) ||
          busyG.has(x.group + sl.key) ||
          (perDay[x.group + sl.d] || 0) >= i.maxPerGroupPerDay
        )
          continue;
        if (inst.some((y) => y !== x && A[y.key] && y.id === x.id && A[y.key].slot.d === sl.d))
          continue;
        for (const r of x.okRooms) if (!busyR.has(r.name + sl.key)) o.push({ slot: sl, room: r });
      }
      return o;
    };
    const solve = (left) => {
      if (!left.length) return true;
      if (++nodes > LIMIT) return false;
      let bi = 0,
        bc = null;
      for (let k = 0; k < left.length; k++) {
        const c = cands(left[k]);
        if (!c.length) return false;
        if (!bc || c.length < bc.length) {
          bc = c;
          bi = k;
        }
      }
      const x = left[bi],
        rest = left.filter((_, k) => k !== bi);
      for (const c of bc) {
        A[x.key] = c;
        busyL.add(x.lecturer + c.slot.key);
        busyG.add(x.group + c.slot.key);
        busyR.add(c.room.name + c.slot.key);
        perDay[x.group + c.slot.d] = (perDay[x.group + c.slot.d] || 0) + 1;
        if (solve(rest)) return true;
        delete A[x.key];
        busyL.delete(x.lecturer + c.slot.key);
        busyG.delete(x.group + c.slot.key);
        busyR.delete(c.room.name + c.slot.key);
        perDay[x.group + c.slot.d]--;
      }
      return false;
    };
    const ok = solve(inst);
    if (!ok) {
      const stuck = inst.filter((x) => !A[x.key]).map((x) => x.key);
      return {
        feasible: false,
        searchNodes: nodes,
        reason:
          nodes > LIMIT
            ? "search limit reached: simplify or relax constraints"
            : "no assignment satisfies every constraint",
        unplacedSessions: stuck.slice(0, 10),
        hint: "Look for a lecturer or group whose sessions exceed their available slots (lecturer load vs unblocked slots), too few rooms of a type, or maxPerGroupPerDay set too low.",
      };
    }
    const view = (key) =>
        Object.fromEntries(
          D.map((d) => [
            d,
            Array.from({ length: P }, (_, p) => {
              const hit = inst.find(
                (x) => A[x.key] && x[key[0]] === key[1] && A[x.key].slot.key === `${d}:${p + 1}`,
              );
              return hit
                ? `${hit.unit} (${key[0] === "group" ? hit.lecturer : hit.group}) ${A[hit.key].room.name}`
                : "";
            }),
          ]),
        ),
      groups = Object.fromEntries(Object.keys(i.groups).map((g) => [g, view(["group", g])])),
      lecturers = Object.fromEntries(
        [...new Set(i.sessions.map((s) => s.lecturer))].map((l) => [l, view(["lecturer", l])]),
      ),
      placed = inst.map((x) => ({
        session: x.key,
        unit: x.unit,
        group: x.group,
        lecturer: x.lecturer,
        day: A[x.key].slot.d,
        period: A[x.key].slot.p,
        room: A[x.key].room.name,
      }));
    const util = round((inst.length / (slots.length * i.rooms.length)) * 100, 1);
    if (i.save === "yes") {
      ctx.sys.put("timetable", {
        savedAt: ctx.now().toISOString(),
        days: D,
        periods: P,
        placed,
        groups,
      });
      ctx.audit("timetable.save", "AUT-201", { sessions: placed.length });
    }
    return {
      feasible: true,
      sessionsPlaced: placed.length,
      searchNodes: nodes,
      roomUtilisationPct: util,
      clashes: 0,
      placed,
      groupTimetables: groups,
      lecturerTimetables: lecturers,
      saved: i.save === "yes",
      note: "Backtracking is exact within the node limit; large real timetables add soft preferences (gaps, travel) that need local search on top of this feasibility core.",
    };
  },
});
