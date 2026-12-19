import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ICTL-111",
  lab: "ICTL",
  title: "Software licence compliance & reclamation analysis",
  summary:
    "Reconciles purchased entitlements against discovered installations: finds over-deployment, expired subscriptions still in use, unused installs to reclaim, and quantifies the exposure and the savings.",
  fields: [
    f("asOf", "text", "2026-10-25"),
    f("inactiveDays", "number", 90),
    f("entitlements", "json", [
      {
        product: "OfficeSuite",
        type: "subscription",
        seats: 50,
        expires: "2026-12-31",
        costPerSeat: 12000,
      },
      { product: "CAD-Pro", type: "perpetual", seats: 5, expires: null, costPerSeat: 80000 },
      {
        product: "AV-Endpoint",
        type: "subscription",
        seats: 100,
        expires: "2026-09-30",
        costPerSeat: 2500,
      },
    ]),
    f("installs", "json", []),
  ],
  run(i) {
    const now = Date.parse(i.asOf);
    need(!Number.isNaN(now), "asOf must be a date");
    let inst = i.installs;
    if (!Array.isArray(inst) || !inst.length) {
      inst = [];
      const mk = (p, n, stale) => {
        for (let k = 0; k < n; k++)
          inst.push({
            host: `PC-${p.slice(0, 3)}-${k + 1}`,
            product: p,
            lastUsed: new Date(now - (k < stale ? 150 : (k % 20) + 1) * 864e5)
              .toISOString()
              .slice(0, 10),
          });
      };
      mk("OfficeSuite", 56, 8);
      mk("CAD-Pro", 6, 1);
      mk("AV-Endpoint", 90, 0);
      mk("Unlicensed-Tool", 3, 0);
    }
    const rows = i.entitlements.map((e) => {
        const used = inst.filter((x) => x.product === e.product),
          expired = e.expires && Date.parse(e.expires) < now,
          stale = used.filter((x) => (now - Date.parse(x.lastUsed)) / 864e5 > i.inactiveDays),
          over = Math.max(0, used.length - (expired ? 0 : e.seats));
        return {
          product: e.product,
          type: e.type,
          seatsOwned: e.seats,
          installed: used.length,
          status: expired ? "ENTITLEMENT EXPIRED" : over ? "OVER-DEPLOYED" : "COMPLIANT",
          overDeployedBy: over,
          expiredButInstalled: expired ? used.length : 0,
          reclaimableInactive: stale.length,
          reclaimHosts: stale.map((x) => x.host).slice(0, 15),
          exposureCost: round(over * e.costPerSeat, 0),
          potentialSavingIfReclaimed: round(
            Math.min(stale.length, Math.max(0, e.seats - (used.length - stale.length))) *
              (e.type === "subscription" ? e.costPerSeat : 0),
            0,
          ),
        };
      }),
      known = new Set(i.entitlements.map((e) => e.product)),
      unlicensed = [
        ...new Set(inst.filter((x) => !known.has(x.product)).map((x) => x.product)),
      ].map((p) => ({
        product: p,
        installs: inst.filter((x) => x.product === p).length,
        issue: "No entitlement on record",
      }));
    return {
      asOf: i.asOf,
      products: rows,
      unlicensedSoftware: unlicensed,
      totalExposure: rows.reduce((s, r) => s + r.exposureCost, 0),
      totalReclaimSaving: rows.reduce((s, r) => s + r.potentialSavingIfReclaimed, 0),
      verdict:
        rows.some((r) => r.status !== "COMPLIANT") || unlicensed.length
          ? "NON-COMPLIANT: remediate before an audit"
          : "COMPLIANT",
      note: "Default installs are synthetic data generated for the demonstration.",
    };
  },
});
