import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "IPL-208",
  lab: "IPLAB",
  title: "Traffic policing vs shaping: token-bucket verdicts, delay and drops per packet",
  summary:
    "Runs the same packet arrival trace through a single-rate token-bucket policer (conform or drop) and a shaper (delay until tokens are available, drop when the buffer is full), reporting per-packet outcomes, achieved rate, queueing delay and burst behaviour.",
  fields: [
    f("cirBps", "number", 80000),
    f("cbsBytes", "number", 3000),
    f("shaperBufferBytes", "number", 6000),
    f("packets", "json", [
      { t: 0, bytes: 1500 },
      { t: 0, bytes: 1500 },
      { t: 0, bytes: 1500 },
      { t: 10, bytes: 1500 },
      { t: 20, bytes: 1500 },
      { t: 400, bytes: 1500 },
      { t: 410, bytes: 1500 },
    ]),
  ],
  run(i) {
    need(
      i.cirBps > 0 && i.cbsBytes > 0 && Array.isArray(i.packets) && i.packets.length,
      "cir, cbs and packets required",
    );
    const P = [...i.packets].sort((a, b) => a.t - b.t),
      rate = i.cirBps / 8 / 1000;
    need(
      P.every((p) => p.bytes > 0 && p.bytes <= i.cbsBytes),
      "every packet must be <= CBS or it can never conform",
    ); // bytes per ms
    let tok = i.cbsBytes,
      last = 0;
    const pol = P.map((p) => {
      tok = Math.min(i.cbsBytes, tok + (p.t - last) * rate);
      last = p.t;
      const ok = tok >= p.bytes;
      if (ok) tok -= p.bytes;
      return { t: p.t, bytes: p.bytes, verdict: ok ? "conform" : "drop" };
    });
    let sTok = i.cbsBytes,
      sLast = 0,
      free = 0,
      backlog = [];
    const shp = P.map((p) => {
      const inQ = backlog.filter((x) => x.dep > p.t).reduce((s, x) => s + x.bytes, 0);
      if (inQ + p.bytes > i.shaperBufferBytes && inQ > 0)
        return { t: p.t, bytes: p.bytes, verdict: "drop (buffer full)" };
      const start = Math.max(p.t, free);
      sTok = Math.min(i.cbsBytes, sTok + (start - sLast) * rate);
      let dep = start;
      if (sTok >= p.bytes) sTok -= p.bytes;
      else {
        const wait = (p.bytes - sTok) / rate;
        dep = start + wait;
        sTok = 0;
      }
      sLast = dep;
      free = dep;
      backlog.push({ dep, bytes: p.bytes });
      return {
        t: p.t,
        bytes: p.bytes,
        departsAtMs: round(dep, 2),
        delayMs: round(dep - p.t, 2),
        verdict: dep > p.t ? "delayed" : "sent on time",
      };
    });
    const span = Math.max(1, P.at(-1).t - P[0].t),
      sent = (a, v) => a.filter((x) => x.verdict.startsWith(v)).reduce((s, x) => s + x.bytes, 0);
    return {
      policer: {
        verdicts: pol,
        conformBytes: sent(pol, "conform"),
        droppedBytes: sent(pol, "drop"),
        dropPct: round((sent(pol, "drop") / P.reduce((s, p) => s + p.bytes, 0)) * 100, 1),
      },
      shaper: {
        verdicts: shp,
        droppedBytes: sent(shp, "drop"),
        maxDelayMs: Math.max(...shp.filter((x) => x.delayMs !== undefined).map((x) => x.delayMs)),
      },
      comparison:
        "The policer drops excess immediately (no added delay, TCP sees loss); the shaper smooths bursts by buffering (adds delay, fewer drops). Shape on egress toward a slower link; police at ingress to enforce a contract.",
      offeredRateBps: Math.round((P.reduce((s, p) => s + p.bytes, 0) * 8000) / span),
    };
  },
});
