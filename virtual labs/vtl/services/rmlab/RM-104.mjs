import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "RM-104",
  lab: "RMLAB",
  title: "Records storage capacity planner (shelving, boxes & growth)",
  summary:
    "Converts annual record accessions into boxes and linear metres, projects shelf requirement under growth and retention disposal, and gives the year the registry runs out of space and the shelving to add.",
  fields: [
    f("currentBoxes", "number", 2400),
    f("boxesPerAnnum", "number", 520),
    f("growthPct", "number", 6),
    f("disposalBoxesPerAnnum", "number", 150),
    f("boxWidthCm", "number", 10),
    f("shelfLengthM", "number", 1),
    f("shelvesPerBay", "number", 5),
    f("bays", "number", 80),
    f("years", "number", 10),
    f("utilisationCapPct", "number", 85),
  ],
  run(i) {
    need(
      i.boxWidthCm > 0 && i.shelfLengthM > 0 && i.years >= 1 && i.years <= 50,
      "dimensions>0, years 1-50",
    );
    const per = Math.floor((i.shelfLengthM * 100) / i.boxWidthCm),
      cap = per * i.shelvesPerBay * i.bays,
      usable = Math.floor((cap * i.utilisationCapPct) / 100);
    let boxes = i.currentBoxes,
      add = i.boxesPerAnnum,
      out = null;
    const rows = [];
    for (let y = 1; y <= i.years; y++) {
      boxes += add - i.disposalBoxesPerAnnum;
      add *= 1 + i.growthPct / 100;
      rows.push({
        year: y,
        accessions: round(add, 0),
        boxes: round(boxes, 0),
        linearMetres: round((boxes * i.boxWidthCm) / 100, 0),
        utilisationPct: round((boxes / cap) * 100, 1),
      });
      if (out === null && boxes > usable) out = y;
    }
    const final = rows[rows.length - 1].boxes,
      needBoxes = Math.max(0, final - usable),
      perBay = per * i.shelvesPerBay;
    return {
      boxesPerShelf: per,
      boxesPerBay: perBay,
      currentCapacity: cap,
      usableCapacityAtCap: usable,
      projection: rows,
      spaceExhaustedInYear: out,
      additionalBaysNeeded: Math.ceil(needBoxes / (perBay * (i.utilisationCapPct / 100))),
      advice: out
        ? `Registry exceeds ${i.utilisationCapPct}% by year ${out}: schedule disposal, off-site storage, or digitisation`
        : "Capacity sufficient over the horizon",
      note: "Disposal numbers must reflect approved retention schedules: nothing is destroyed without authorisation.",
    };
  },
});
