import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const safe = (avail, alloc, need_) => {
  const n = alloc.length,
    w = [...avail],
    fin = Array(n).fill(false),
    seq = [],
    steps = [];
  for (let r = 0; r < n; r++) {
    const k = need_.findIndex((nd, p) => !fin[p] && nd.every((x, j) => x <= w[j]));
    if (k < 0) break;
    steps.push({ run: `P${k}`, workBefore: [...w], needs: need_[k] });
    alloc[k].forEach((x, j) => (w[j] += x));
    fin[k] = true;
    seq.push(`P${k}`);
  }
  return {
    safe: seq.length === n,
    seq,
    steps,
    stuck: fin.map((x, k) => (x ? null : `P${k}`)).filter(Boolean),
  };
};
export default svc({
  id: "ICTL-202",
  lab: "ICTL",
  title:
    "Banker's algorithm: deadlock avoidance with safe-sequence search & resource-request decision",
  summary:
    "Computes each process's remaining need from maximum claim and current allocation, searches for a safe sequence in which every process can finish, and evaluates a new resource request by tentatively granting it and re-running the safety test, granting only if the resulting state stays safe.",
  fields: [
    f("available", "json", [3, 3, 2]),
    f("max", "json", [
      [7, 5, 3],
      [3, 2, 2],
      [9, 0, 2],
      [2, 2, 2],
      [4, 3, 3],
    ]),
    f("allocation", "json", [
      [0, 1, 0],
      [2, 0, 0],
      [3, 0, 2],
      [2, 1, 1],
      [0, 0, 2],
    ]),
    f("requestProcess", "number", 1),
    f("request", "json", [1, 0, 2]),
  ],
  run(i) {
    const A = i.available,
      M = i.max,
      L = i.allocation,
      n = M.length,
      m = A.length;
    need(
      n >= 1 &&
        L.length === n &&
        M.every((r) => r.length === m) &&
        L.every((r) => r.length === m) &&
        [...A, ...M.flat(), ...L.flat()].every((x) => Number.isInteger(x) && x >= 0),
      "integer non-negative matrices of matching size",
    );
    need(
      M.every((r, p) => r.every((x, j) => L[p][j] <= x)),
      "allocation exceeds maximum claim for a process",
    );
    const nd = M.map((r, p) => r.map((x, j) => x - L[p][j])),
      base = safe(A, L, nd),
      p = i.requestProcess,
      R = i.request;
    need(
      Number.isInteger(p) &&
        p >= 0 &&
        p < n &&
        R.length === m &&
        R.every((x) => Number.isInteger(x) && x >= 0),
      "requestProcess and request vector invalid",
    );
    let decision, why;
    if (R.some((x, j) => x > nd[p][j])) {
      decision = "DENY (error)";
      why = "request exceeds the process's declared maximum claim";
    } else if (R.some((x, j) => x > A[j])) {
      decision = "WAIT";
      why = "not enough resources available right now";
    } else {
      const A2 = A.map((x, j) => x - R[j]),
        L2 = L.map((r, q) => (q === p ? r.map((x, j) => x + R[j]) : r)),
        nd2 = nd.map((r, q) => (q === p ? r.map((x, j) => x - R[j]) : r)),
        t = safe(A2, L2, nd2);
      decision = t.safe ? "GRANT" : "DENY (unsafe)";
      why = t.safe
        ? `state stays safe, e.g. sequence ${t.seq.join(" → ")}`
        : `granting would leave an UNSAFE state (cannot guarantee ${t.stuck.join(", ")} can finish): possible deadlock`;
    }
    return {
      need: nd,
      currentStateSafe: base.safe,
      safeSequence: base.safe ? base.seq.join(" → ") : null,
      steps: base.steps,
      blockedProcesses: base.stuck,
      request: { process: `P${p}`, vector: R, decision, reason: why },
      note: "An unsafe state does not mean deadlock has happened, only that it cannot be ruled out. The algorithm needs every process to declare its maximum claim up front, which limits real-world use.",
    };
  },
});
