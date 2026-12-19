import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export const erlangB = (E, m) => {
  let b = 1;
  for (let k = 1; k <= m; k++) b = (E * b) / (k + E * b);
  return b;
};
export default svc({
  id: "IPL-206",
  lab: "IPLAB",
  title: "Erlang-B trunk dimensioning: blocking probability, trunks needed & maximum traffic",
  summary:
    "Converts calls per hour and mean holding time to offered traffic in Erlangs, computes the blocking probability for a trunk group with the stable Erlang-B recursion, finds the minimum trunks for a target grade of service and the maximum traffic a given group can carry, and shows the diminishing returns of adding trunks.",
  fields: [
    f("callsPerHour", "number", 300),
    f("holdSeconds", "number", 120),
    f("trunks", "number", 12),
    f("targetBlockingPct", "number", 1),
  ],
  run(i) {
    need(
      i.callsPerHour > 0 &&
        i.holdSeconds > 0 &&
        Number.isInteger(i.trunks) &&
        i.trunks >= 1 &&
        i.trunks <= 2000 &&
        i.targetBlockingPct > 0 &&
        i.targetBlockingPct < 100,
      "positive traffic, integer trunks 1-2000, target 0-100%",
    );
    const E = (i.callsPerHour * i.holdSeconds) / 3600,
      g = i.targetBlockingPct / 100;
    let need_ = 1;
    while (erlangB(E, need_) > g) need_++;
    let lo = 0,
      hi = i.trunks * 2 + 10;
    for (let k = 0; k < 80; k++) {
      const mid = (lo + hi) / 2;
      erlangB(mid, i.trunks) > g ? (hi = mid) : (lo = mid);
    }
    const B = erlangB(E, i.trunks);
    return {
      offeredErlangs: round(E, 3),
      blockingProbabilityPct: round(B * 100, 3),
      carriedErlangs: round(E * (1 - B), 3),
      callsBlockedPerHour: round(i.callsPerHour * B, 1),
      trunkUtilisationPct: round(((E * (1 - B)) / i.trunks) * 100, 1),
      trunksNeededForTarget: need_,
      maxTrafficAtTargetErlangs: round(lo, 3),
      marginalTrunkGain: [i.trunks - 1, i.trunks, i.trunks + 1, i.trunks + 2]
        .filter((m) => m >= 1)
        .map((m) => ({ trunks: m, blockingPct: round(erlangB(E, m) * 100, 3) })),
      assumptions:
        "Poisson arrivals, blocked calls cleared, infinite sources (Erlang-B). Use Erlang-C when callers queue.",
    };
  },
});
