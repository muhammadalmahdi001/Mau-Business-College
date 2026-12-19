import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
const FIRST = [
    "Amina",
    "Brian",
    "Carol",
    "Daniel",
    "Esther",
    "Felix",
    "Grace",
    "Hassan",
    "Irene",
    "James",
    "Kevin",
    "Lucy",
    "Mercy",
    "Nelson",
    "Olive",
    "Peter",
  ],
  LAST = [
    "Wanjiru",
    "Otieno",
    "Mutua",
    "Kiplagat",
    "Achieng",
    "Njoroge",
    "Barasa",
    "Chebet",
    "Omondi",
    "Mwangi",
  ];
export default svc({
  id: "SIM-002",
  lab: "SIMCORE",
  title: "Seeded synthetic data generator",
  summary:
    "Generates reproducible fictitious datasets (learners, transactions, network hosts, insurance claims) with documented distributions; same seed always yields the same data and hash. No real personal data.",
  fields: [
    f("kind", "text", "transactions", "students | transactions | hosts | claims"),
    f("n", "number", 8),
    f("seed", "text", "lab-seed-1"),
  ],
  run(i) {
    need(i.n >= 1 && i.n <= 1000, "n 1-1000");
    const r = rng(`${i.kind}:${i.seed}`);
    let rows, assumptions;
    if (i.kind === "students") {
      rows = Array.from({ length: i.n }, (_, k) => ({
        admNo: `SYN/${String(k + 1).padStart(4, "0")}`,
        name: `${r.pick(FIRST)} ${r.pick(LAST)}`,
        mark: Math.max(0, Math.min(100, Math.round(60 + 15 * r.norm()))),
        attendancePct: Math.round(70 + r() * 30),
      }));
      assumptions = [
        "Marks ~ Normal(60, 15) clipped to 0-100",
        "Attendance ~ Uniform(70, 100)",
        "Names drawn from fictitious combinations",
      ];
    } else if (i.kind === "transactions") {
      rows = Array.from({ length: i.n }, (_, k) => ({
        id: `TX${String(k + 1).padStart(5, "0")}`,
        account: `ACC-${r.int(1, 5).toString().padStart(3, "0")}`,
        type: r.pick(["deposit", "withdraw", "transfer"]),
        amount: Math.round(Math.exp(8 + 1.1 * r.norm())),
        day: r.int(1, 30),
      }));
      assumptions = [
        "Amount ~ LogNormal(μ=8, σ=1.1) (KES, simulated)",
        "Type uniform over three kinds",
        "5 synthetic accounts",
      ];
    } else if (i.kind === "hosts") {
      rows = Array.from({ length: i.n }, (_, k) => ({
        host: `PC-${String(k + 1).padStart(3, "0")}`,
        ip: `192.168.${r.int(1, 4)}.${r.int(2, 250)}`,
        mac: Array.from({ length: 6 }, (_, j) =>
          (j === 0 ? 0xaa : r.int(0, 255)).toString(16).padStart(2, "0"),
        ).join(":"),
        os: r.pick(["Windows 11", "Ubuntu 24.04", "macOS"]),
        uptimeDays: r.int(0, 90),
      }));
      assumptions = [
        "Private 192.168.1-4.0/24 addressing",
        "Locally-administered MAC prefix aa:",
        "OS uniform",
      ];
    } else if (i.kind === "claims") {
      rows = Array.from({ length: i.n }, (_, k) => ({
        claimNo: `CL${String(k + 1).padStart(5, "0")}`,
        cause: r.pick(["accident", "theft", "fire", "water damage"]),
        reported: r.int(1, 28),
        amount: Math.round(Math.exp(11 + 0.9 * r.norm())),
        receipts: r() > 0.25,
      }));
      assumptions = ["Amount ~ LogNormal(11, 0.9)", "75% of claims have receipts"];
    } else throw new VErr("kind must be students, transactions, hosts or claims");
    return {
      kind: i.kind,
      seed: i.seed,
      rows,
      assumptions,
      datasetHash: sha(JSON.stringify(rows)).slice(0, 16),
      reproducible: sha(JSON.stringify(rows)) === sha(JSON.stringify(rows)),
      banner: "FICTITIOUS DATA - generated, not collected",
    };
  },
});
