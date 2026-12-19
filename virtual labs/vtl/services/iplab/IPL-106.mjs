import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
// TCP congestion control per RTT: slow start, congestion avoidance, Tahoe vs Reno loss reaction; throughput & BDP.
const sim = (algo, rounds, ssthresh0, loss) => {
  let cwnd = 1,
    ss = ssthresh0;
  const out = [];
  for (let r = 1; r <= rounds; r++) {
    const phase = cwnd < ss ? "slow-start" : "congestion-avoidance";
    out.push({ rtt: r, cwnd: round(cwnd, 2), ssthresh: ss, phase, event: "" });
    if (loss.includes(r)) {
      ss = Math.max(2, cwnd / 2);
      cwnd = algo === "tahoe" ? 1 : ss;
      out.at(-1).event = algo === "tahoe" ? "loss: cwnd=1" : "loss (3 dup-ACK): fast recovery";
    } else cwnd = cwnd < ss ? Math.min(cwnd * 2, ss) : cwnd + 1;
  }
  return out;
};
export default svc({
  id: "IPL-106",
  lab: "IPLAB",
  title: "TCP congestion-window & throughput simulator",
  summary:
    "Plots cwnd per RTT for Tahoe and Reno through slow start, congestion avoidance and loss events; computes average throughput and compares the window with the path bandwidth-delay product.",
  fields: [
    f("rounds", "number", 30),
    f("initialSsthresh", "number", 16),
    f("lossAtRtt", "json", [10, 22]),
    f("mss", "number", 1460, "MSS bytes"),
    f("rttMs", "number", 80),
    f("pathMbps", "number", 20),
  ],
  run(i) {
    need(i.rounds >= 5 && i.rounds <= 200, "rounds 5-200");
    need(Array.isArray(i.lossAtRtt), "lossAtRtt must be an array");
    const T = sim("tahoe", i.rounds, i.initialSsthresh, i.lossAtRtt),
      Rn = sim("reno", i.rounds, i.initialSsthresh, i.lossAtRtt),
      bdp = (i.pathMbps * 1e6 * (i.rttMs / 1000)) / 8,
      bdpSeg = bdp / i.mss,
      thr = (t) =>
        round(
          ((t.reduce((s, x) => s + x.cwnd, 0) / t.length) * i.mss * 8) / (i.rttMs / 1000) / 1e6,
          2,
        );
    return {
      tahoeAvgMbps: thr(T),
      renoAvgMbps: thr(Rn),
      pathCapacityMbps: i.pathMbps,
      bdpBytes: Math.round(bdp),
      bdpSegments: round(bdpSeg, 1),
      windowNeededToFillPipeSegments: Math.ceil(bdpSeg),
      reachedFullUtilisation: Rn.some((x) => x.cwnd >= bdpSeg),
      tahoe: T,
      reno: Rn,
      lesson:
        "After a loss Reno resumes from ssthresh (half the window) while Tahoe restarts at 1 MSS, so Reno recovers throughput faster; neither can exceed the path BDP.",
      svg: lineChart({
        title: "cwnd (segments) per RTT",
        xs: T.map((x) => x.rtt),
        series: [
          { name: "Tahoe", values: T.map((x) => x.cwnd) },
          { name: "Reno", values: Rn.map((x) => x.cwnd) },
        ],
      }),
    };
  },
});
