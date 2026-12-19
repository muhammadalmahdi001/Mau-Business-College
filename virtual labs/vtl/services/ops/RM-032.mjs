import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
export default svc({
  id: "RM-032",
  lab: "RMLAB",
  title: "Archive environmental monitoring (synthetic sensors)",
  summary:
    "Analyses temperature and RH readings against storage standards: out-of-range excursions with duration, 24-hour fluctuation, mould-risk (RH > 65%) and recommended corrective actions.",
  fields: [
    f("limits", "json", {
      tempMin: 16,
      tempMax: 21,
      rhMin: 30,
      rhMax: 55,
      maxDailyTempSwing: 4,
      maxDailyRhSwing: 10,
      mouldRh: 65,
    }),
    f(
      "readings",
      "json",
      Array.from({ length: 48 }, (_, k) => ({
        hour: k,
        tempC: round(19 + 2.5 * Math.sin(k / 4) + (k > 30 && k < 36 ? 3 : 0), 1),
        rh: round(45 + 8 * Math.cos(k / 5) + (k >= 20 && k <= 27 ? 14 : 0), 1),
      })),
    ),
  ],
  run(i) {
    const L = i.limits,
      R = i.readings;
    need(R.length >= 2, "need readings");
    const exc = [];
    const scan = (key, lo, hi, label) => {
      let cur = null;
      for (const r of R) {
        const bad = r[key] < lo ? "below" : r[key] > hi ? "above" : null;
        if (bad && (!cur || cur.dir !== bad)) {
          if (cur) exc.push(cur);
          cur = { metric: label, dir: bad, fromHour: r.hour, toHour: r.hour, peak: r[key] };
        } else if (bad) {
          cur.toHour = r.hour;
          cur.peak = bad === "above" ? Math.max(cur.peak, r[key]) : Math.min(cur.peak, r[key]);
        } else if (cur) {
          exc.push(cur);
          cur = null;
        }
      }
      if (cur) exc.push(cur);
    };
    scan("tempC", L.tempMin, L.tempMax, "Temperature");
    scan("rh", L.rhMin, L.rhMax, "Relative humidity");
    const days = {};
    R.forEach((r) => (days[Math.floor(r.hour / 24)] ||= []).push(r));
    const daily = Object.entries(days)
        .map(([d, rs]) => ({
          day: +d + 1,
          tempSwing: round(
            Math.max(...rs.map((r) => r.tempC)) - Math.min(...rs.map((r) => r.tempC)),
            1,
          ),
          rhSwing: round(Math.max(...rs.map((r) => r.rh)) - Math.min(...rs.map((r) => r.rh)), 1),
        }))
        .map((x) => ({
          ...x,
          tempSwingOk: x.tempSwing <= L.maxDailyTempSwing,
          rhSwingOk: x.rhSwing <= L.maxDailyRhSwing,
        })),
      mould = R.filter((r) => r.rh > L.mouldRh);
    return {
      excursions: exc.map((e) => ({ ...e, durationHours: e.toHour - e.fromHour + 1 })),
      dailyFluctuation: daily,
      mouldRiskHours: mould.length,
      compliancePct: round(
        (R.filter(
          (r) => r.tempC >= L.tempMin && r.tempC <= L.tempMax && r.rh >= L.rhMin && r.rh <= L.rhMax,
        ).length /
          R.length) *
          100,
        1,
      ),
      actions: [
        exc.some((e) => e.metric === "Relative humidity" && e.dir === "above") &&
          "RH high: check dehumidifier, HVAC and building leaks; inspect holdings for mould",
        exc.some((e) => e.metric === "Temperature" && e.dir === "above") &&
          "Temperature high: check cooling plant and sun exposure",
        daily.some((d) => !d.rhSwingOk) &&
          "Large RH swings stress paper/parchment: stabilise HVAC set-points",
        mould.length && "Mould risk: isolate affected boxes, do not brush; call conservator",
      ].filter(Boolean),
      banner: "Synthetic sensor data",
    };
  },
});
