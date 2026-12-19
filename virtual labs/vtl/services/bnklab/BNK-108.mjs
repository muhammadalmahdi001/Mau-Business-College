import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const iso = (d) => d.toISOString().slice(0, 10),
  isBiz = (d, H) => d.getUTCDay() % 6 !== 0 && !H.includes(iso(d)),
  addBiz = (d, n, H) => {
    const x = new Date(d);
    while (n > 0) {
      x.setUTCDate(x.getUTCDate() + 1);
      if (isBiz(x, H)) n--;
    }
    return x;
  };
export default svc({
  id: "BNK-108",
  lab: "BNKLAB",
  title: "Cheque & payment clearing calendar: cut-off times, value dates and fund availability",
  summary:
    "Applies cut-off times, business-day counting over weekends and public holidays and the clearing cycle (T+n) to each deposited item, returning the processing date, value date, funds-available date and the effect of a return/dishonour.",
  fields: [
    f("cutoffHour", "number", 14),
    f("clearingDays", "number", 3),
    f("holidays", "json", ["2026-12-25", "2026-12-26", "2026-12-12"]),
    f("items", "json", [
      { id: "CHQ-1", depositedAt: "2026-12-09T10:15:00", amount: 250000, type: "cheque" },
      { id: "CHQ-2", depositedAt: "2026-12-10T15:40:00", amount: 80000, type: "cheque" },
      {
        id: "CHQ-3",
        depositedAt: "2026-12-23T11:00:00",
        amount: 125000,
        type: "cheque",
        returned: "Refer to drawer",
      },
      { id: "EFT-1", depositedAt: "2026-12-11T09:00:00", amount: 40000, type: "eft" },
    ]),
    f("returnDays", "number", 2),
  ],
  run(i) {
    need(
      i.cutoffHour >= 0 && i.cutoffHour <= 23 && i.clearingDays >= 0 && i.clearingDays <= 10,
      "cutoffHour 0-23, clearingDays 0-10",
    );
    const H = i.holidays,
      rows = i.items.map((it) => {
        const t = new Date(it.depositedAt + (it.depositedAt.endsWith("Z") ? "" : "Z"));
        need(!Number.isNaN(+t), `${it.id}: bad date`);
        let day = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
        const afterCut = t.getUTCHours() >= i.cutoffHour,
          nonBiz = !isBiz(day, H);
        let proc = new Date(day);
        if (afterCut || nonBiz) proc = addBiz(day, 1, H);
        else proc = day;
        const n = it.type === "eft" ? 1 : i.clearingDays,
          value = addBiz(proc, n, H),
          avail = addBiz(value, 0, H),
          why = [
            nonBiz ? "deposited on a non-business day" : null,
            afterCut ? `after the ${i.cutoffHour}:00 cut-off` : null,
          ].filter(Boolean);
        const out = {
          item: it.id,
          type: it.type,
          amount: it.amount,
          deposited: it.depositedAt,
          processedOn: iso(proc),
          reason: why.join(" and ") || "within cut-off on a business day",
          valueDate: iso(value),
          fundsAvailable: iso(avail),
          calendarDaysWait: Math.round((value - day) / 864e5),
        };
        if (it.returned) {
          const ret = addBiz(value, i.returnDays, H);
          out.dishonoured = {
            reason: it.returned,
            returnedByDate: iso(ret),
            effect: `Credit of ${it.amount} reversed on or before ${iso(ret)}; any funds spent in between create an unauthorised overdraft`,
            advice: "Do not release value against uncleared effects without risk approval.",
          };
        }
        return out;
      });
    return {
      schedule: rows,
      holidaysConsidered: H.length,
      note: "Real clearing cycles, cut-offs and return windows are set by the clearing house rules and the bank's terms: these are parameters here.",
    };
  },
});
