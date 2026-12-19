import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
export default svc({
  id: "ICTL-007",
  lab: "ICTL",
  title: "Backup, restore & recovery planner",
  summary:
    "Given a backup history and a failure time, builds the correct restore chain (full + latest differential / incrementals), computes data loss vs RPO and restore time vs RTO, and checks 3-2-1.",
  fields: [
    f("backups", "json", [
      { id: "F1", type: "full", hour: 0, gb: 500 },
      { id: "I1", type: "incr", hour: 24, gb: 20 },
      { id: "I2", type: "incr", hour: 48, gb: 25 },
      { id: "I3", type: "incr", hour: 72, gb: 22 },
      { id: "F2", type: "full", hour: 168, gb: 520 },
      { id: "D1", type: "diff", hour: 192, gb: 40 },
    ]),
    f("failureHour", "number", 200),
    f("rpoHours", "number", 24),
    f("rtoHours", "number", 4),
    f("restoreGbPerHour", "number", 150),
    f("copies", "json", [
      { media: "disk", offsite: false },
      { media: "tape", offsite: true },
    ]),
  ],
  run(i) {
    const B = i.backups.filter((b) => b.hour <= i.failureHour).sort((a, b) => a.hour - b.hour);
    const full = [...B].reverse().find((b) => b.type === "full");
    need(full, "No full backup before the failure: unrecoverable");
    const after = B.filter((b) => b.hour > full.hour),
      diff = [...after].reverse().find((b) => b.type === "diff"),
      chain = [full];
    if (diff) {
      chain.push(diff);
      chain.push(...after.filter((b) => b.type === "incr" && b.hour > diff.hour));
    } else chain.push(...after.filter((b) => b.type === "incr"));
    const last = chain.at(-1),
      loss = i.failureHour - last.hour,
      gb = sum(chain.map((c) => c.gb)),
      hrs = gb / i.restoreGbPerHour,
      media = new Set(i.copies.map((c) => c.media)),
      c321 = {
        threeCopies: i.copies.length + 1 >= 3,
        twoMedia: media.size >= 2,
        oneOffsite: i.copies.some((c) => c.offsite),
      };
    return {
      restoreOrder: chain.map((c) => `${c.id} (${c.type}, hour ${c.hour})`),
      dataLossHours: loss,
      rpoMet: loss <= i.rpoHours,
      restoreSizeGb: gb,
      restoreHours: round(hrs, 2),
      rtoMet: hrs <= i.rtoHours,
      threeTwoOne: { ...c321, compliant: Object.values(c321).every(Boolean) },
      advice: [
        loss > i.rpoHours &&
          "Backup interval is too long for the RPO: schedule more frequent incrementals.",
        hrs > i.rtoHours &&
          "Restore exceeds RTO: add faster media, more frequent fulls or use differentials.",
        !c321.threeCopies && "3-2-1 rule: keep at least three copies of the data.",
        !c321.twoMedia && "3-2-1 rule: keep the copies on at least two different media types.",
        !c321.oneOffsite && "3-2-1 rule: keep at least one copy off-site.",
      ].filter(Boolean),
    };
  },
});
