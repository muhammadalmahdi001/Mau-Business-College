import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "OFF-105",
  lab: "OFFLAB",
  title: "Travel claim & itinerary calculator: per diem, mileage and reconciliation",
  summary:
    "Computes a staff travel claim from an itinerary: nights and per-diem by rate band with meal deductions for provided meals, mileage by distance, receipts vs claim, and flags items over cap or lacking a receipt.",
  fields: [
    f(
      "perDiem",
      "json",
      { lodgingCap: 8000, meals: 3500, incidental: 800 },
      "ILLUSTRATIVE: set to the institution's rates",
    ),
    f("mileageRate", "number", 45),
    f("trip", "json", {
      depart: "2026-11-03",
      return: "2026-11-06",
      kmDriven: 640,
      mealsProvided: [{ date: "2026-11-04", meals: 2 }],
      lodgingReceipts: [
        { night: "2026-11-03", amount: 7600 },
        { night: "2026-11-04", amount: 9500 },
        { night: "2026-11-05", amount: null },
      ],
      taxiReceipts: [1200, 800],
    }),
  ],
  run(i) {
    const t = i.trip,
      d0 = new Date(t.depart + "T00:00:00Z"),
      d1 = new Date(t.return + "T00:00:00Z");
    need(d1 > d0, "return must be after depart");
    const nights = Math.round((d1 - d0) / 864e5),
      days = nights + 1,
      mealPerMeal = i.perDiem.meals / 3,
      ded = sum((t.mealsProvided || []).map((m) => m.meals * mealPerMeal)),
      flags = [],
      lodging = t.lodgingReceipts.map((l) => {
        let paid = l.amount;
        if (paid == null) {
          flags.push(
            `${l.night}: no lodging receipt: only claimable at a flat allowance if policy allows`,
          );
          return { night: l.night, receipt: null, allowed: 0 };
        }
        const allowed = Math.min(paid, i.perDiem.lodgingCap);
        if (paid > i.perDiem.lodgingCap)
          flags.push(
            `${l.night}: lodging ${paid} exceeds cap ${i.perDiem.lodgingCap} (excess ${paid - i.perDiem.lodgingCap} not payable)`,
          );
        return { night: l.night, receipt: paid, allowed };
      });
    need(
      t.lodgingReceipts.length === nights,
      `expected ${nights} nights of lodging entries, got ${t.lodgingReceipts.length}`,
    );
    const meals = i.perDiem.meals * days - ded,
      inc = i.perDiem.incidental * days,
      mile = t.kmDriven * i.mileageRate,
      taxi = sum(t.taxiReceipts),
      tot = sum(lodging.map((l) => l.allowed)) + meals + inc + mile + taxi;
    return {
      days,
      nights,
      lodging,
      mealAllowance: round(meals, 0),
      mealDeductionForProvidedMeals: round(ded, 0),
      incidental: inc,
      mileage: { km: t.kmDriven, amount: round(mile, 0) },
      taxi,
      totalClaim: round(tot, 0),
      flags,
      note: "Rates and caps are parameters: use the current travel policy. Claims need approved travel authority beforehand.",
    };
  },
});
