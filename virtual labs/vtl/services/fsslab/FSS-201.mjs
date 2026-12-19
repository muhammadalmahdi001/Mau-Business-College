import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "FSS-201",
  lab: "FSSLAB",
  title:
    "Payroll engine: banded PAYE, reliefs, statutory deductions with caps, net pay & employer cost",
  summary:
    "Computes net pay from gross by applying progressive tax bands, personal relief and allowable deductions, then percentage-based statutory deductions with floors and caps, voluntary deductions and the employer's own contributions. All rates, bands and caps are inputs: the defaults are illustrative and MUST be replaced with the current statutory tables before any real payroll run.",
  fields: [
    f("grossMonthly", "number", 150000),
    f("bands", "json", [
      { upTo: 24000, ratePct: 10 },
      { upTo: 32333, ratePct: 25 },
      { upTo: 500000, ratePct: 30 },
      { upTo: 800000, ratePct: 32.5 },
      { upTo: null, ratePct: 35 },
    ]),
    f("personalRelief", "number", 2400),
    f("deductions", "json", [
      { name: "Pension scheme (employee)", ratePct: 5, cap: 20000, taxDeductible: true },
      { name: "Health levy", ratePct: 2.75, min: 300, taxDeductible: false },
      { name: "Housing levy", ratePct: 1.5, taxDeductible: true },
    ]),
    f("employer", "json", [
      { name: "Pension scheme (employer)", ratePct: 5, cap: 20000 },
      { name: "Housing levy (employer)", ratePct: 1.5 },
    ]),
    f("voluntary", "json", [{ name: "SACCO savings", amount: 5000 }]),
  ],
  run(i) {
    need(
      i.grossMonthly > 0 && Array.isArray(i.bands) && i.bands.length && i.personalRelief >= 0,
      "gross > 0, bands[], relief >= 0",
    );
    let last = 0;
    for (const b of i.bands) {
      need(
        b.ratePct >= 0 && b.ratePct <= 100 && (b.upTo === null || b.upTo > last),
        "bands must be increasing; last upTo = null",
      );
      if (b.upTo !== null) last = b.upTo;
    }
    need(i.bands.at(-1).upTo === null, "last band must have upTo = null");
    const ded = i.deductions.map((d) => {
        let a = (i.grossMonthly * d.ratePct) / 100;
        if (d.min !== undefined) a = Math.max(a, d.min);
        if (d.cap !== undefined) a = Math.min(a, d.cap);
        return { name: d.name, amount: round(a, 2), taxDeductible: !!d.taxDeductible };
      }),
      shield = ded.filter((d) => d.taxDeductible).reduce((s, d) => s + d.amount, 0),
      taxable = Math.max(0, i.grossMonthly - shield);
    let prev = 0,
      tax = 0;
    const detail = [];
    for (const b of i.bands) {
      const top = b.upTo ?? Infinity,
        part = Math.max(0, Math.min(taxable, top) - prev);
      if (part > 0) {
        detail.push({
          band: `${prev + 1}-${b.upTo ?? "above"}`,
          taxedAmount: round(part, 2),
          ratePct: b.ratePct,
          tax: round((part * b.ratePct) / 100, 2),
        });
        tax += (part * b.ratePct) / 100;
      }
      prev = top;
      if (taxable <= top) break;
    }
    const paye = Math.max(0, tax - i.personalRelief),
      vol = i.voluntary.reduce((s, v) => s + v.amount, 0),
      totalDed = ded.reduce((s, d) => s + d.amount, 0),
      net = i.grossMonthly - totalDed - paye - vol,
      emp = i.employer.map((d) => ({
        name: d.name,
        amount: round(Math.min(d.cap ?? Infinity, (i.grossMonthly * d.ratePct) / 100), 2),
      }));
    return {
      gross: i.grossMonthly,
      statutoryDeductions: ded,
      taxableIncome: round(taxable, 2),
      taxByBand: detail,
      taxBeforeRelief: round(tax, 2),
      personalRelief: i.personalRelief,
      paye: round(paye, 2),
      voluntaryDeductions: vol,
      netPay: round(net, 2),
      netPctOfGross: round((net / i.grossMonthly) * 100, 1),
      effectiveTaxRatePct: round((paye / i.grossMonthly) * 100, 2),
      employerContributions: emp,
      totalEmployerCost: round(i.grossMonthly + emp.reduce((s, e) => s + e.amount, 0), 2),
      warning:
        "Illustrative defaults only: statutory bands, rates and caps change by Finance Act. Load the current tables from the revenue authority before paying anyone.",
    };
  },
});
