import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
export default svc({
  id: "OFF-006",
  lab: "OFFLAB",
  title: "Calendar conflict resolution & slot finder",
  summary:
    "Detects attendee and room double-bookings in a diary, then finds the first slot (within working hours) free for all required attendees and a room for a new meeting request.",
  fields: [
    f("workHours", "json", [8, 17]),
    f("events", "json", [
      {
        id: "E1",
        title: "Board prep",
        date: "2026-10-26",
        start: "09:00",
        end: "10:30",
        attendees: ["MD", "PA"],
        room: "Boardroom",
      },
      {
        id: "E2",
        title: "Finance review",
        date: "2026-10-26",
        start: "10:00",
        end: "11:00",
        attendees: ["MD", "CFO"],
        room: "Room 2",
      },
      {
        id: "E3",
        title: "Training",
        date: "2026-10-26",
        start: "10:30",
        end: "12:00",
        attendees: ["PA"],
        room: "Boardroom",
      },
    ]),
    f("request", "json", {
      title: "Strategy call",
      date: "2026-10-26",
      durationMin: 60,
      attendees: ["MD", "CFO", "PA"],
      rooms: ["Boardroom", "Room 2"],
      earliest: "08:00",
    }),
  ],
  run(i) {
    const m = (t) => {
        const [h, mi] = t.split(":").map(Number);
        need(h >= 0 && h < 24 && mi >= 0 && mi < 60, `Invalid time ${t}`);
        return h * 60 + mi;
      },
      E = i.events.map((e) => ({ ...e, s: m(e.start), e: m(e.end) }));
    E.forEach((e) => need(e.e > e.s, `${e.id}: end must be after start`));
    const conf = [];
    for (let a = 0; a < E.length; a++)
      for (let b = a + 1; b < E.length; b++) {
        const A = E[a],
          B = E[b];
        if (A.date !== B.date || A.s >= B.e || B.s >= A.e) continue;
        const ppl = A.attendees.filter((x) => B.attendees.includes(x));
        if (ppl.length)
          conf.push({
            type: "ATTENDEE DOUBLE-BOOKING",
            events: [A.id, B.id],
            who: ppl,
            overlap: `${Math.max(A.s, B.s)}-${Math.min(A.e, B.e)} min`,
          });
        if (A.room && A.room === B.room)
          conf.push({ type: "ROOM DOUBLE-BOOKING", events: [A.id, B.id], room: A.room });
      }
    const q = i.request,
      dur = q.durationMin,
      hh = i.workHours.map((h) => h * 60),
      busy = (who, s, e) =>
        E.some((x) => x.date === q.date && x.attendees.includes(who) && s < x.e && x.s < e),
      roomFree = (r, s, e) =>
        !E.some((x) => x.date === q.date && x.room === r && s < x.e && x.s < e);
    let slot = null;
    for (let s = Math.max(hh[0], m(q.earliest || "00:00")); s + dur <= hh[1] && !slot; s += 15) {
      if (q.attendees.some((p) => busy(p, s, s + dur))) continue;
      const room = q.rooms.find((r) => roomFree(r, s, s + dur));
      if (room)
        slot = {
          start: `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`,
          end: `${String(Math.floor((s + dur) / 60)).padStart(2, "0")}:${String((s + dur) % 60).padStart(2, "0")}`,
          room,
        };
    }
    return {
      conflicts: conf,
      firstAvailableSlot: slot,
      message: slot
        ? `Book ${q.title} on ${q.date} ${slot.start}-${slot.end} in ${slot.room}`
        : "No common slot that day: propose another date or shorten the meeting",
      protocol: conf.length
        ? "Contact the organisers of the lower-priority meeting and agree a move before changing the diary."
        : undefined,
    };
  },
});
