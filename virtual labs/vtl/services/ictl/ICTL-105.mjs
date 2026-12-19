import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
const order = (algo, reqs, head, dir, max) => {
  const R = [...reqs];
  if (algo === "fcfs") return R;
  if (algo === "sstf") {
    const left = [...R],
      o = [];
    let h = head;
    while (left.length) {
      left.sort((a, b) => Math.abs(a - h) - Math.abs(b - h) || a - b);
      h = left.shift();
      o.push(h);
    }
    return o;
  }
  const lo = R.filter((x) => x < head).sort((a, b) => b - a),
    hi = R.filter((x) => x >= head).sort((a, b) => a - b);
  if (algo === "look") return dir === "up" ? [...hi, ...lo] : [...lo, ...hi.reverse()];
  if (algo === "scan") return dir === "up" ? [...hi, max, ...lo] : [...lo, 0, ...hi.reverse()];
  const loAsc = [...lo].reverse();
  return dir === "up" ? [...hi, max, 0, ...loAsc] : [...lo, 0, max, ...[...hi].reverse()];
}; // c-scan
export default svc({
  id: "ICTL-105",
  lab: "ICTL",
  title: "Disk-scheduling simulator (FCFS, SSTF, SCAN, C-SCAN, LOOK)",
  summary:
    "Serves a queue of cylinder requests under five head-scheduling algorithms and compares total head movement, average seek time and the worst wait, with the head path plotted.",
  fields: [
    f("requests", "json", [98, 183, 37, 122, 14, 124, 65, 67]),
    f("head", "number", 53),
    f("cylinders", "number", 200),
    f("direction", "text", "up", "", ["up", "down"]),
    f("seekMsPerCylinder", "number", 0.1),
  ],
  run(i) {
    need(
      Array.isArray(i.requests) && i.requests.length >= 1 && i.requests.length <= 500,
      "1-500 requests",
    );
    const max = i.cylinders - 1;
    need(
      i.requests.every((x) => Number.isInteger(x) && x >= 0 && x <= max) &&
        i.head >= 0 &&
        i.head <= max,
      `cylinders must be 0..${max}`,
    );
    const res = ["fcfs", "sstf", "scan", "cscan", "look"].map((a) => {
        const o = order(a, i.requests, i.head, i.direction, max);
        let pos = i.head,
          mv = 0;
        const path = [i.head],
          wait = {};
        for (const c of o) {
          mv += Math.abs(c - pos);
          pos = c;
          path.push(c);
          if (i.requests.includes(c) && !(c in wait)) wait[c] = mv;
        }
        return {
          algorithm: a,
          totalMovement: mv,
          avgSeekMs: round((mv * i.seekMsPerCylinder) / i.requests.length, 2),
          worstWaitCylinders: Math.max(...Object.values(wait)),
          serviceOrder: o,
          path,
        };
      }),
      best = [...res].sort((a, b) => a.totalMovement - b.totalMovement)[0];
    return {
      results: res.map(({ path, ...r }) => r),
      bestTotalMovement: best.algorithm,
      note: "SSTF minimises movement greedily but can starve distant requests; SCAN/C-SCAN bound the wait; C-SCAN gives more uniform waits. (C-SCAN return sweep counted as head movement here.)",
      svg: lineChart({
        title: `Head path (${best.algorithm})`,
        xs: best.path.map((_, k) => k),
        series: [{ name: best.algorithm, values: best.path }],
      }),
    };
  },
});
