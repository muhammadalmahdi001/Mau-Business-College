import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const off = (tz, d) => {
  const p = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(d),
    g = (t) => +p.find((x) => x.type === t).value;
  return (
    (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) -
      Math.floor(d.getTime() / 60000) * 60000) /
    60000
  );
};
export default svc({
  id: "OFF-202",
  lab: "OFFLAB",
  title:
    "Meeting-time finder across time zones (DST-aware) within each participant's working hours",
  summary:
    "Scans the chosen UTC day in 30-minute steps, converts each slot to every participant's local time with the IANA time-zone rules (so daylight-saving changes on that date are respected), keeps the slots that fall inside everybody's working hours and not on their weekend, and ranks them by fairness, i.e. the least inconvenient local hour for the worst-off person.",
  fields: [
    f("date", "text", "2026-11-10"),
    f("durationMin", "number", 60),
    f("participants", "json", [
      { name: "Nairobi campus", tz: "Africa/Nairobi", startHour: 8, endHour: 17 },
      { name: "London partner", tz: "Europe/London", startHour: 9, endHour: 17 },
      { name: "New York alumni", tz: "America/New_York", startHour: 8, endHour: 18 },
    ]),
  ],
  run(i) {
    need(
      /^\d{4}-\d{2}-\d{2}$/.test(i.date) &&
        !isNaN(new Date(i.date)) &&
        i.durationMin >= 30 &&
        i.durationMin <= 240 &&
        i.durationMin % 30 === 0,
      "date YYYY-MM-DD, duration 30-240 in 30-minute steps",
    );
    const P = i.participants;
    need(Array.isArray(P) && P.length >= 2 && P.length <= 12, "2-12 participants");
    for (const p of P) {
      try {
        new Intl.DateTimeFormat("en", { timeZone: p.tz });
      } catch {
        need(false, `unknown time zone "${p.tz}" (use IANA names such as Africa/Nairobi)`);
      }
      need(
        p.startHour >= 0 && p.endHour <= 24 && p.startHour < p.endHour,
        `${p.name}: working hours invalid`,
      );
    }
    const base = Date.parse(i.date + "T00:00:00Z"),
      slots = [];
    for (let m = 0; m < 24 * 60; m += 30) {
      const s = new Date(base + m * 60000),
        e = new Date(base + (m + i.durationMin) * 60000),
        loc = P.map((p) => {
          const o1 = off(p.tz, s),
            o2 = off(p.tz, e),
            a = new Date(s.getTime() + o1 * 60000),
            b = new Date(e.getTime() + o2 * 60000),
            ah = a.getUTCHours() + a.getUTCMinutes() / 60,
            bh =
              b.getUTCHours() +
              b.getUTCMinutes() / 60 +
              (b.getUTCDate() !== a.getUTCDate() ? 24 : 0),
            dow = a.getUTCDay(),
            mid = (ah + bh) / 2;
          return {
            name: p.name,
            local: `${a.toISOString().slice(0, 10)} ${a.toISOString().slice(11, 16)}-${b.toISOString().slice(11, 16)}`,
            utcOffsetH: o1 / 60,
            ok:
              dow !== 0 &&
              dow !== 6 &&
              ah >= p.startHour &&
              bh <= p.endHour &&
              b.getUTCDate() === a.getUTCDate(),
            inconvenience: Math.abs(mid - (p.startHour + p.endHour) / 2),
          };
        });
      if (loc.every((l) => l.ok))
        slots.push({
          utcStart: s.toISOString().slice(0, 16) + "Z",
          worstInconvenienceHours:
            Math.round(Math.max(...loc.map((l) => l.inconvenience)) * 10) / 10,
          local: loc.map((l) => ({ name: l.name, local: l.local, utcOffsetHours: l.utcOffsetH })),
        });
    }
    slots.sort((a, b) => a.worstInconvenienceHours - b.worstInconvenienceHours);
    return {
      date: i.date,
      durationMin: i.durationMin,
      feasibleSlots: slots.length,
      best: slots[0] || null,
      alternatives: slots.slice(1, 5),
      advice: slots.length
        ? "First slot minimises the worst-off participant's distance from the middle of their working day. Rotate unfair slots across a recurring meeting."
        : "No common window: shorten the meeting, widen working hours, split into two sessions or meet asynchronously.",
      dstNote:
        "Offsets come from the IANA database for the chosen date, so a meeting just after a clock change is placed correctly (UK and US change on different dates).",
    };
  },
});
