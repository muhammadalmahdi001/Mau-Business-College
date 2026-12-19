import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "SDL-207",
  lab: "SDLAB",
  title: "Query plan cost estimator: full scan vs B-tree index, selectivity break-even",
  summary:
    "Estimates page I/O for a full table scan, a clustered index range scan and an unclustered index lookup from row count, row width, page size and B-tree fan-out, finds the selectivity at which the optimiser should stop using the unclustered index and explains the cheapest plan.",
  fields: [
    f("rows", "number", 2000000),
    f("rowBytes", "number", 200),
    f("pageBytes", "number", 8192),
    f("keyBytes", "number", 8),
    f("pointerBytes", "number", 8),
    f("selectivityPct", "number", 0.5),
    f("randomIoCost", "number", 4, "cost of a random page read vs 1 for sequential"),
  ],
  run(i) {
    need(
      i.rows >= 1 &&
        i.rowBytes > 0 &&
        i.rowBytes <= i.pageBytes &&
        i.selectivityPct > 0 &&
        i.selectivityPct <= 100 &&
        i.randomIoCost >= 1,
      "check inputs",
    );
    const rpp = Math.floor(i.pageBytes / i.rowBytes),
      pages = Math.ceil(i.rows / rpp),
      fan = Math.floor(i.pageBytes / (i.keyBytes + i.pointerBytes)),
      height = Math.max(1, Math.ceil(Math.log(i.rows) / Math.log(fan))),
      leaf = Math.ceil(i.rows / fan),
      sel = i.selectivityPct / 100,
      match = Math.max(1, Math.round(i.rows * sel));
    const seq = pages * 1,
      clustered = (height + Math.ceil(pages * sel)) * 1 + (height - 1) * (i.randomIoCost - 1),
      leafPages = Math.max(1, Math.ceil(leaf * sel)),
      unclustered =
        height * i.randomIoCost + leafPages + Math.min(match, pages * 3) * i.randomIoCost; // heap fetches: one random read per row, capped at table pages x small factor
    const unc = (s) => {
      const m = Math.max(1, Math.round(i.rows * s));
      return (
        height * i.randomIoCost +
        Math.max(1, Math.ceil(leaf * s)) +
        Math.min(m, pages) * i.randomIoCost
      );
    };
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      unc(mid) < seq ? (lo = mid) : (hi = mid);
    }
    const plans = [
      { plan: "Full table scan", pageReads: seq, cost: round(seq, 0) },
      {
        plan: "Clustered index range scan",
        pageReads: height + Math.ceil(pages * sel),
        cost: round(clustered, 0),
      },
      {
        plan: "Unclustered index + heap fetches",
        pageReads: height + leafPages + Math.min(match, pages),
        cost: round(unclustered, 0),
      },
    ].sort((a, b) => a.cost - b.cost);
    return {
      rowsPerPage: rpp,
      tablePages: pages,
      indexFanout: fan,
      btreeHeight: height,
      leafPages: leaf,
      matchingRows: match,
      plans,
      cheapest: plans[0].plan,
      breakEvenSelectivityPctForUnclusteredIndex: round(lo * 100, 3),
      advice:
        sel * 100 > lo * 100
          ? "Above the break-even selectivity the optimiser prefers a sequential scan: random heap fetches cost more than reading the whole table."
          : "Selective enough that the index wins.",
      formula:
        "height = ceil(log_fanout(rows)); unclustered cost = height x random + leaf pages + min(matches, table pages) x random",
    };
  },
});
