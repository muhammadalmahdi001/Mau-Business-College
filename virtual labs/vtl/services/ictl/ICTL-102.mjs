import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
// Page replacement: FIFO / LRU / OPT / Clock, frame sweep and Belady's anomaly detection.
const run = (algo, refs, F) => {
  const fr = [],
    ref = [],
    trace = [];
  let faults = 0,
    hand = 0;
  refs.forEach((p, t) => {
    const hit = fr.includes(p);
    let ev = null;
    if (hit) {
      if (algo === "lru") {
        fr.splice(fr.indexOf(p), 1);
        fr.push(p);
      }
      if (algo === "clock") ref[fr.indexOf(p)] = 1;
    } else {
      faults++;
      if (fr.length < F) {
        fr.push(p);
        ref.push(1);
      } else if (algo === "fifo" || algo === "lru") {
        ev = fr.shift();
        fr.push(p);
      } else if (algo === "opt") {
        const nxt = fr.map((x) => {
          const k = refs.indexOf(x, t + 1);
          return k < 0 ? Infinity : k;
        });
        const v = nxt.indexOf(Math.max(...nxt));
        ev = fr[v];
        fr[v] = p;
      } else {
        while (ref[hand]) {
          ref[hand] = 0;
          hand = (hand + 1) % F;
        }
        ev = fr[hand];
        fr[hand] = p;
        ref[hand] = 1;
        hand = (hand + 1) % F;
      }
    }
    trace.push({ ref: p, fault: !hit, evicted: ev, frames: [...fr] });
  });
  return { faults, trace };
};
export default svc({
  id: "ICTL-102",
  lab: "ICTL",
  title: "Page-replacement simulator with Belady anomaly detection",
  summary:
    "Runs FIFO, LRU, Optimal and Clock over a reference string for a chosen frame count, sweeps 1..N frames to chart fault curves, and detects Belady's anomaly (more frames producing more faults).",
  fields: [
    f("references", "json", [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5]),
    f("frames", "number", 3),
    f("maxFrames", "number", 7),
    f("traceAlgorithm", "text", "fifo", "", ["fifo", "lru", "opt", "clock"]),
  ],
  run(i) {
    const R = i.references;
    need(Array.isArray(R) && R.length >= 2 && R.length <= 2000, "references: 2-2000 page numbers");
    need(
      i.frames >= 1 && i.frames <= 16 && i.maxFrames >= i.frames && i.maxFrames <= 16,
      "frames 1-16",
    );
    const algos = ["fifo", "lru", "opt", "clock"],
      sweep = algos.map((a) => ({
        algorithm: a,
        faultsByFrames: Array.from({ length: i.maxFrames }, (_, k) => run(a, R, k + 1).faults),
      })),
      anomalies = sweep.flatMap((s) =>
        s.faultsByFrames.flatMap((x, k) =>
          k > 0 && x > s.faultsByFrames[k - 1]
            ? [
                {
                  algorithm: s.algorithm,
                  from: `${k} frames: ${s.faultsByFrames[k - 1]} faults`,
                  to: `${k + 1} frames: ${x} faults`,
                },
              ]
            : [],
        ),
      );
    const sel = run(i.traceAlgorithm, R, i.frames);
    return {
      atFrames: i.frames,
      faults: Object.fromEntries(algos.map((a) => [a, run(a, R, i.frames).faults])),
      hitRatioPct: Object.fromEntries(
        algos.map((a) => [
          a,
          Math.round((1 - run(a, R, i.frames).faults / R.length) * 10000) / 100,
        ]),
      ),
      sweep,
      beladyAnomalies: anomalies,
      anomalyNote: anomalies.length
        ? "Belady's anomaly: only FIFO-like (non-stack) algorithms can show it; LRU and OPT never do."
        : "No anomaly on this string. Try 1,2,3,4,1,2,5,1,2,3,4,5 with FIFO at 3 vs 4 frames.",
      trace: sel.trace,
      svg: lineChart({
        title: "Page faults vs frames",
        xs: sweep[0].faultsByFrames.map((_, k) => k + 1),
        series: sweep.map((s) => ({ name: s.algorithm, values: s.faultsByFrames })),
      }),
    };
  },
});
