import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Optical power budget: fibre attenuation + connectors + splices + margin vs transmitter/receiver specs; max reach.
export default svc({
  id: "IPL-108",
  lab: "IPLAB",
  title: "Fibre-optic link power budget",
  summary:
    "Computes total link loss (fibre, connectors, splices, margin), received power and remaining margin against the receiver sensitivity and overload point, then the maximum supportable distance.",
  fields: [
    f("txPowerDbm", "number", -3),
    f("rxSensitivityDbm", "number", -18),
    f("rxOverloadDbm", "number", -1),
    f("attenuationDbPerKm", "number", 0.35, "fibre attenuation at the wavelength (datasheet)"),
    f("lengthKm", "number", 12),
    f("connectorPairs", "number", 4),
    f("connectorLossDb", "number", 0.5),
    f("splices", "number", 6),
    f("spliceLossDb", "number", 0.1),
    f("safetyMarginDb", "number", 3),
  ],
  run(i) {
    for (const k of [
      "attenuationDbPerKm",
      "lengthKm",
      "connectorPairs",
      "splices",
      "safetyMarginDb",
    ])
      need(i[k] >= 0, `${k} must be >= 0`);
    need(i.attenuationDbPerKm > 0, "attenuation must be > 0");
    const fibre = i.attenuationDbPerKm * i.lengthKm,
      con = i.connectorPairs * i.connectorLossDb,
      spl = i.splices * i.spliceLossDb,
      loss = fibre + con + spl,
      rx = i.txPowerDbm - loss,
      budget = i.txPowerDbm - i.rxSensitivityDbm,
      margin = budget - loss,
      avail = budget - con - spl - i.safetyMarginDb,
      reach = avail / i.attenuationDbPerKm;
    const status =
      rx > i.rxOverloadDbm
        ? "FAIL: receiver overload (add an attenuator)"
        : margin < i.safetyMarginDb
          ? margin >= 0
            ? "MARGINAL: works but below the safety margin"
            : "FAIL: loss exceeds budget"
          : "PASS";
    return {
      lossBreakdownDb: {
        fibre: round(fibre, 2),
        connectors: round(con, 2),
        splices: round(spl, 2),
        total: round(loss, 2),
      },
      powerBudgetDb: round(budget, 2),
      receivedPowerDbm: round(rx, 2),
      marginDb: round(margin, 2),
      requiredMarginDb: i.safetyMarginDb,
      maxReachKm: round(Math.max(0, reach), 2),
      status,
      check:
        "Always verify with an OTDR / power meter: a calculation does not replace measurement.",
    };
  },
});
