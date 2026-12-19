import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const hm = (m) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
  pm = (s) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
export default svc({
  id: "OFF-204",
  lab: "OFFLAB",
  title:
    "Time-blocking day planner: Eisenhower triage, fixed appointments, breaks and overflow report",
  summary:
    "Triages tasks by urgency and importance (do, schedule, delegate, drop), keeps fixed appointments where they are, then packs the remaining tasks into free working-hour gaps by priority and deadline with a break after long blocks, splitting a task across gaps when allowed, and reports what did not fit so the day is honest.",
  fields: [
    f("dayStart", "text", "08:00"),
    f("dayEnd", "text", "17:00"),
    f("lunch", "text", "12:30-13:30"),
    f("fixed", "json", [
      { title: "Staff meeting", start: "09:00", end: "10:00" },
      { title: "Supervisor call", start: "14:30", end: "15:00" },
    ]),
    f("tasks", "json", [
      {
        title: "Mark practical assessments",
        minutes: 120,
        urgent: true,
        important: true,
        deadline: "16:00",
      },
      { title: "Prepare Friday lab", minutes: 90, urgent: false, important: true },
      { title: "Reply to routine emails", minutes: 40, urgent: true, important: false },
      { title: "Update notice board", minutes: 20, urgent: false, important: false },
      { title: "Review curriculum draft", minutes: 60, urgent: false, important: true },
    ]),
    f("breakAfterMin", "number", 90),
    f("breakMin", "number", 10),
    f("allowSplit", "text", "yes", "split tasks", ["yes", "no"]),
  ],
  run(i) {
    const ds = pm(i.dayStart),
      de = pm(i.dayEnd),
      [ls, le] = i.lunch.split("-").map(pm);
    need(ds < de && ls >= ds && le <= de && ls < le, "day, lunch times invalid");
    const busy = [
      ...i.fixed.map((x) => ({ title: x.title, s: pm(x.start), e: pm(x.end), kind: "fixed" })),
      { title: "Lunch", s: ls, e: le, kind: "lunch" },
    ].sort((a, b) => a.s - b.s);
    for (let k = 1; k < busy.length; k++)
      need(busy[k].s >= busy[k - 1].e, `"${busy[k].title}" overlaps "${busy[k - 1].title}"`);
    need(
      busy.every((b) => b.s >= ds && b.e <= de),
      "fixed items must be within the working day",
    );
    const quad = (t) =>
        t.urgent && t.important ? 1 : !t.urgent && t.important ? 2 : t.urgent ? 3 : 4,
      tasks = i.tasks
        .map((t) => {
          need(t.minutes >= 5 && t.minutes <= 480, `${t.title}: minutes 5-480`);
          return {
            ...t,
            q: quad(t),
            name: [
              "",
              "DO NOW (urgent + important)",
              "SCHEDULE (important)",
              "DELEGATE / batch (urgent, less important)",
              "DROP or defer (neither)",
            ][quad(t)],
          };
        })
        .sort(
          (a, b) =>
            a.q - b.q ||
            (a.deadline ? pm(a.deadline) : 9999) - (b.deadline ? pm(b.deadline) : 9999),
        ),
      gaps = [];
    let cur = ds;
    for (const b of busy) {
      if (b.s > cur) gaps.push([cur, b.s]);
      cur = Math.max(cur, b.e);
    }
    if (cur < de) gaps.push([cur, de]);
    const plan = busy.map((b) => ({ start: b.s, end: b.e, title: b.title, kind: b.kind })),
      over = [];
    let work = 0;
    for (const t of tasks) {
      if (t.q === 4) {
        over.push({ title: t.title, reason: "quadrant 4: dropped by triage" });
        continue;
      }
      let left = t.minutes;
      for (const g of gaps) {
        while (left > 0 && g[1] - g[0] >= (i.allowSplit === "yes" ? 15 : left)) {
          const len = Math.min(left, g[1] - g[0], i.breakAfterMin);
          if (i.allowSplit !== "yes" && len < left) break;
          const s = g[0];
          plan.push({
            start: s,
            end: s + len,
            title: t.title + (len < t.minutes ? " (part)" : ""),
            kind: "task",
            quadrant: t.name,
          });
          g[0] += len;
          left -= len;
          work += len;
          if (left > 0 && len === i.breakAfterMin && g[1] - g[0] > i.breakMin + 15) {
            plan.push({ start: g[0], end: g[0] + i.breakMin, title: "Break", kind: "break" });
            g[0] += i.breakMin;
          }
        }
        if (left <= 0) break;
      }
      if (left > 0)
        over.push({ title: t.title, unscheduledMinutes: left, reason: "no free time left today" });
    }
    plan.sort((a, b) => a.start - b.start);
    const late = plan
      .filter((p) => p.kind === "task")
      .filter((p) => {
        const t = tasks.find((x) => p.title.startsWith(x.title));
        return t && t.deadline && p.end > pm(t.deadline);
      })
      .map((p) => p.title);
    return {
      schedule: plan.map((p) => ({
        time: `${hm(p.start)}-${hm(p.end)}`,
        title: p.title,
        type: p.kind,
        ...(p.quadrant ? { quadrant: p.quadrant } : {}),
      })),
      focusMinutes: work,
      freeMinutesLeft: gaps.reduce((s, g) => s + Math.max(0, g[1] - g[0]), 0),
      didNotFit: over,
      deadlineMisses: late,
      advice: over.length
        ? "More work than time: negotiate deadlines or delegate before the day starts, rather than silently working late."
        : "Plan fits the day with buffer.",
    };
  },
});
