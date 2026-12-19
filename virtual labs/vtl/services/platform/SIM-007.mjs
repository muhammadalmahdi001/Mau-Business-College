import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "SIM-007",
  lab: "SIMCORE",
  title: "Safe fault & data-quality injection",
  summary:
    "Injects reproducible faults (missing values, outliers, duplicates, typos, wrong types) into a clean dataset for troubleshooting exercises; the answer key is sealed by hash and revealed only to trainers.",
  fields: [
    f("dataset", "json", [
      { id: 1, name: "Amina", score: 72 },
      { id: 2, name: "Brian", score: 65 },
      { id: 3, name: "Carol", score: 81 },
      { id: 4, name: "Daniel", score: 58 },
      { id: 5, name: "Esther", score: 90 },
      { id: 6, name: "Felix", score: 77 },
    ]),
    f("faults", "json", { missing: 1, outlier: 1, duplicate: 1, typo: 1, wrongType: 1 }),
    f("seed", "text", "fi-1"),
    f("reveal", "number", 0, "trainer only"),
  ],
  run(i, ctx) {
    const D = structuredClone(i.dataset),
      r = rng(i.seed),
      key = [],
      num = Object.keys(D[0] || {}).filter((k) => typeof D[0][k] === "number" && k !== "id"),
      str = Object.keys(D[0] || {}).filter((k) => typeof D[0][k] === "string");
    need(D.length >= 3, "dataset needs >= 3 rows");
    const used = new Set(),
      row = () => {
        let k;
        do k = r.int(0, D.length - 1);
        while (used.has(k) && used.size < D.length);
        used.add(k);
        return k;
      };
    for (let n = 0; n < (i.faults.missing || 0); n++) {
      const k = row(),
        col = r.pick([...num, ...str]);
      key.push({ fault: "missing", row: k + 1, column: col });
      D[k][col] = null;
    }
    for (let n = 0; n < (i.faults.outlier || 0) && num.length; n++) {
      const k = row(),
        col = r.pick(num);
      key.push({ fault: "outlier", row: k + 1, column: col, was: D[k][col] });
      D[k][col] *= 10;
    }
    for (let n = 0; n < (i.faults.typo || 0) && str.length; n++) {
      const k = row(),
        col = r.pick(str),
        s = D[k][col];
      if (s && s.length > 2) {
        key.push({ fault: "typo", row: k + 1, column: col, was: s });
        D[k][col] = s[1] + s[0] + s.slice(2);
      }
    }
    for (let n = 0; n < (i.faults.wrongType || 0) && num.length; n++) {
      const k = row(),
        col = r.pick(num);
      key.push({ fault: "wrongType", row: k + 1, column: col, was: D[k][col] });
      D[k][col] = `${D[k][col]} marks`;
    }
    for (let n = 0; n < (i.faults.duplicate || 0); n++) {
      const k = r.int(0, D.length - 1);
      key.push({ fault: "duplicate", row: D.length + 1, copyOfRow: k + 1 });
      D.push({ ...D[k] });
    }
    const out = {
      faultyDataset: D,
      faultsInjected: key.length,
      faultTypes: [...new Set(key.map((x) => x.fault))],
      sealedKeyHash: sha(JSON.stringify(key)).slice(0, 20),
    };
    if (i.reveal) {
      forbid(
        ["trainer", "admin"].includes(ctx.user.role),
        "Only trainers can reveal the answer key",
      );
      out.answerKey = key;
    }
    return out;
  },
});
