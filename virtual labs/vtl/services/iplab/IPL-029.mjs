import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
export default svc({
  id: "IPL-029",
  lab: "IPLAB",
  title: "Network performance measurement",
  summary:
    "Computes latency stats, RFC 3550-style jitter, packet loss and throughput from samples; grades suitability for web, video and VoIP.",
  fields: [
    f("latencyMs", "json", [20, 22, 21, 80, 23, null, 22, 24, 21, null, 25]),
    f("bytesTransferred", "number", 125000000),
    f("durationSec", "number", 20),
    f("linkMbps", "number", 100),
  ],
  run(i) {
    const ok = i.latencyMs.filter((x) => x !== null).map(Number);
    need(ok.length > 1, "need at least 2 successful samples");
    const lost = i.latencyMs.length - ok.length;
    let J = 0;
    for (let k = 1; k < ok.length; k++) J += (Math.abs(ok[k] - ok[k - 1]) - J) / 16;
    const avg = sum(ok) / ok.length,
      thr = (i.bytesTransferred * 8) / i.durationSec / 1e6,
      lossPct = (lost / i.latencyMs.length) * 100,
      jitterSimple = sum(ok.slice(1).map((x, k) => Math.abs(x - ok[k]))) / (ok.length - 1);
    const grade = (okc) => (okc ? "suitable" : "not suitable");
    return {
      latencyMs: { min: Math.min(...ok), avg: round(avg, 2), max: Math.max(...ok) },
      jitterRfc3550Ms: round(J, 2),
      meanAbsJitterMs: round(jitterSimple, 2),
      lossPct: round(lossPct, 1),
      throughputMbps: round(thr, 2),
      linkUtilisationPct: round((thr / i.linkMbps) * 100, 1),
      suitability: {
        web: grade(avg < 300 && lossPct < 5),
        videoConference: grade(avg < 150 && J < 30 && lossPct < 2),
        voip: grade(avg < 150 && J < 30 && lossPct < 1),
      },
      spikes: ok
        .map((x, k) => ({ x, k }))
        .filter((o) => o.x > avg * 2)
        .map((o) => `sample ${o.k + 1}: ${o.x} ms`),
    };
  },
});
