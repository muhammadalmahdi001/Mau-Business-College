import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
const MOVES = [
  [-1, 0, "↑"],
  [0, 1, "→"],
  [1, 0, "↓"],
  [0, -1, "←"],
];
export default svc({
  id: "AIL-208",
  lab: "AILAB",
  title: "Q-learning gridworld: learning curve, learned policy & comparison with the optimal path",
  summary:
    "Trains a tabular Q-learning agent with epsilon-greedy exploration on a grid with walls, pits and a goal, prints the learned greedy policy as arrows, plots steps-per-episode and compares the greedy path with the true shortest path found by breadth-first search.",
  fields: [
    f("grid", "json", ["S...#", ".#.P.", ".#...", "...#G"]),
    f("episodes", "number", 400),
    f("alpha", "number", 0.5),
    f("gamma", "number", 0.95),
    f("epsilon", "number", 0.2),
    f("seed", "text", "rl-q"),
  ],
  run(i) {
    const G = i.grid.map(String),
      H = G.length,
      W = G[0].length;
    need(
      H >= 2 &&
        H <= 12 &&
        G.every((r) => r.length === W) &&
        W <= 12 &&
        i.episodes >= 10 &&
        i.episodes <= 5000 &&
        i.alpha > 0 &&
        i.alpha <= 1 &&
        i.gamma >= 0 &&
        i.gamma < 1 &&
        i.epsilon >= 0 &&
        i.epsilon <= 1,
      "grid up to 12x12 and valid hyper-parameters",
    );
    let start, goal;
    G.forEach((r, a) =>
      [...r].forEach((c, b) => {
        if (c === "S") start = [a, b];
        if (c === "G") goal = [a, b];
      }),
    );
    need(start && goal, "grid needs S and G");
    const cell = (a, b) => (a < 0 || b < 0 || a >= H || b >= W || G[a][b] === "#" ? null : G[a][b]);
    const q = Array.from({ length: H }, () => Array.from({ length: W }, () => [0, 0, 0, 0])),
      r = rng(i.seed),
      step = ([a, b], m) => {
        const na = a + MOVES[m][0],
          nb = b + MOVES[m][1],
          c = cell(na, nb);
        if (c === null) return { s: [a, b], rew: -1, done: false };
        if (c === "G") return { s: [na, nb], rew: 100, done: true };
        if (c === "P") return { s: [na, nb], rew: -100, done: true };
        return { s: [na, nb], rew: -1, done: false };
      };
    const curve = [];
    for (let e = 0; e < i.episodes; e++) {
      let s = start,
        steps = 0,
        total = 0;
      while (steps < 200) {
        const m = r() < i.epsilon ? r.int(0, 3) : q[s[0]][s[1]].indexOf(Math.max(...q[s[0]][s[1]])),
          o = step(s, m);
        q[s[0]][s[1]][m] +=
          i.alpha *
          (o.rew + (o.done ? 0 : i.gamma * Math.max(...q[o.s[0]][o.s[1]])) - q[s[0]][s[1]][m]);
        s = o.s;
        steps++;
        total += o.rew;
        if (o.done) break;
      }
      curve.push(steps);
    }
    const best = (a, b) => q[a][b].indexOf(Math.max(...q[a][b])),
      policy = G.map((row, a) =>
        [...row]
          .map((c, b) =>
            c === "#"
              ? "#"
              : c === "G"
                ? "G"
                : c === "P"
                  ? "P"
                  : q[a][b].every((v) => v === 0)
                    ? "?"
                    : MOVES[best(a, b)][2],
          )
          .join(""),
      );
    let s = start,
      path = [start.join(",")],
      ok = false;
    for (let k = 0; k < H * W; k++) {
      const o = step(s, best(...s));
      if (o.s[0] === s[0] && o.s[1] === s[1]) break;
      s = o.s;
      path.push(s.join(","));
      if (G[s[0]][s[1]] === "G") {
        ok = true;
        break;
      }
      if (G[s[0]][s[1]] === "P") break;
    }
    const dist = Array.from({ length: H }, () => Array(W).fill(-1));
    dist[start[0]][start[1]] = 0;
    const qu = [start];
    while (qu.length) {
      const [a, b] = qu.shift();
      for (const [da, db] of MOVES) {
        const na = a + da,
          nb = b + db,
          c = cell(na, nb);
        if (c !== null && c !== "P" && dist[na][nb] < 0) {
          dist[na][nb] = dist[a][b] + 1;
          qu.push([na, nb]);
        }
      }
    }
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    return {
      policy,
      greedyPathReachesGoal: ok,
      greedyPathLength: ok ? path.length - 1 : null,
      optimalPathLength: dist[goal[0]][goal[1]] < 0 ? null : dist[goal[0]][goal[1]],
      learnedOptimal: ok && path.length - 1 === dist[goal[0]][goal[1]],
      avgStepsFirst50Episodes: round(avg(curve.slice(0, 50)), 1),
      avgStepsLast50Episodes: round(avg(curve.slice(-50)), 1),
      startQ: q[start[0]][start[1]].map((v) => round(v, 2)),
      reading:
        "Steps per episode should fall as the agent learns; epsilon > 0 keeps exploring, so training episodes stay longer than the greedy path. Pits (P) end the episode with a large penalty.",
    };
  },
});
