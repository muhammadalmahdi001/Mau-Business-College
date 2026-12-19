// Reinforcement learning lab: stochastic grid worlds with exact transition models (value / policy iteration),
// tabular Q-learning, SARSA, Expected SARSA and Dyna-Q, multi-armed bandits (epsilon-greedy, UCB1, Thompson
// sampling, gradient bandit) with regret tracking, and CartPole with real physics solved by REINFORCE with a
// learned baseline and by DQN (replay buffer, target network, Huber loss) on the autograd engine.
import { Rng } from "./rng.mjs";
import { argmax, mean, softmax } from "./linalg.mjs";
import { fromRows, noGrad, huber, Tensor } from "./tensor.mjs";
import { mlp } from "./layers.mjs";
import { makeOptimizer, clipGradNorm } from "./optim.mjs";
import { DataError } from "./dataset.mjs";

// ---------------------------------------------------------------------------------------------
// Grid world
// ---------------------------------------------------------------------------------------------
const MOVES = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
]; // up, right, down, left
export const ACTION_NAMES = ["up", "right", "down", "left"];

export class GridWorld {
  // layout characters: S start, G goal, # wall, T trap, . floor. slip = probability the agent slides to a side.
  constructor(
    layout,
    {
      slip = 0,
      stepCost = -0.04,
      goalReward = 1,
      trapReward = -1,
      maxSteps = 200,
      seed = "grid",
    } = {},
  ) {
    const rows = Array.isArray(layout)
      ? layout
      : String(layout)
          .split("\n")
          .map((r) => r.trim())
          .filter(Boolean);
    if (!rows.length || rows.some((r) => r.length !== rows[0].length))
      throw new DataError("The grid must be a non-empty rectangle");
    if (rows.length * rows[0].length > 400)
      throw new DataError("The grid may have at most 400 cells");
    this.rows = rows.length;
    this.cols = rows[0].length;
    this.cells = rows.map((r) => Array.from(r));
    this.slip = slip;
    this.stepCost = stepCost;
    this.goalReward = goalReward;
    this.trapReward = trapReward;
    this.maxSteps = maxSteps;
    this.rng = new Rng(seed);
    let start = null;
    let goals = 0;
    this.cells.forEach((r, i) =>
      r.forEach((c, j) => {
        if (c === "S") start = [i, j];
        if (c === "G") goals++;
      }),
    );
    if (!start) throw new DataError('The grid needs a start cell "S"');
    if (!goals) throw new DataError('The grid needs at least one goal cell "G"');
    this.start = start;
    this.nStates = this.rows * this.cols;
    this.nActions = 4;
    this.reset();
  }

  id(i, j) {
    return i * this.cols + j;
  }
  pos(s) {
    return [Math.floor(s / this.cols), s % this.cols];
  }
  cell(s) {
    const [i, j] = this.pos(s);
    return this.cells[i][j];
  }
  isTerminal(s) {
    const c = this.cell(s);
    return c === "G" || c === "T";
  }
  isWall(s) {
    return this.cell(s) === "#";
  }

  reset() {
    this.state = this.id(...this.start);
    this.steps = 0;
    return this.state;
  }

  move(s, a) {
    const [i, j] = this.pos(s);
    const ni = i + MOVES[a][0];
    const nj = j + MOVES[a][1];
    if (ni < 0 || nj < 0 || ni >= this.rows || nj >= this.cols || this.cells[ni][nj] === "#")
      return s;
    return this.id(ni, nj);
  }

  rewardOf(s2) {
    const c = this.cell(s2);
    return c === "G" ? this.goalReward : c === "T" ? this.trapReward : this.stepCost;
  }

  // Exact transition model: list of { p, next, reward, done } for taking action a in state s.
  transitions(s, a) {
    if (this.isTerminal(s)) return [{ p: 1, next: s, reward: 0, done: true }];
    const outcomes =
      this.slip > 0
        ? [
            [a, 1 - this.slip],
            [(a + 1) % 4, this.slip / 2],
            [(a + 3) % 4, this.slip / 2],
          ]
        : [[a, 1]];
    const merged = new Map();
    for (const [act, p] of outcomes) {
      const n = this.move(s, act);
      merged.set(n, (merged.get(n) || 0) + p);
    }
    return [...merged.entries()].map(([next, p]) => ({
      p,
      next,
      reward: this.rewardOf(next),
      done: this.isTerminal(next),
    }));
  }

  step(a) {
    const t = this.transitions(this.state, a);
    const r = this.rng.random();
    let acc = 0;
    let pick = t[t.length - 1];
    for (const o of t) {
      acc += o.p;
      if (r < acc) {
        pick = o;
        break;
      }
    }
    this.state = pick.next;
    this.steps++;
    const truncated = !pick.done && this.steps >= this.maxSteps;
    return {
      state: pick.next,
      reward: pick.reward,
      done: pick.done || truncated,
      terminal: pick.done,
    };
  }

  render(policy = null) {
    return this.cells
      .map((r, i) =>
        r
          .map((c, j) =>
            (policy && c === ".") || (policy && c === "S")
              ? ["↑", "→", "↓", "←"][policy[this.id(i, j)]]
              : c,
          )
          .join(""),
      )
      .join("\n");
  }
}

export const CLASSIC_GRIDS = {
  small: ["S..#", ".#..", "...T", "#..G"],
  cliff: ["..........", "..........", "..........", "STTTTTTTTG"],
  maze: ["S.#.....", ".##.###.", "....#...", ".####.#.", "......#G"],
};

// ---------------------------------------------------------------------------------------------
// Dynamic programming with the exact model
// ---------------------------------------------------------------------------------------------
export function valueIteration(env, { gamma = 0.95, theta = 1e-8, maxIter = 10000 } = {}) {
  const V = new Float64Array(env.nStates);
  const history = [];
  let iterations = 0;
  for (; iterations < maxIter; iterations++) {
    let delta = 0;
    for (let s = 0; s < env.nStates; s++) {
      if (env.isWall(s) || env.isTerminal(s)) continue;
      let best = -Infinity;
      for (let a = 0; a < 4; a++) {
        let q = 0;
        for (const o of env.transitions(s, a))
          q += o.p * (o.reward + (o.done ? 0 : gamma * V[o.next]));
        best = Math.max(best, q);
      }
      delta = Math.max(delta, Math.abs(best - V[s]));
      V[s] = best;
    }
    history.push(delta);
    if (delta < theta) {
      iterations++;
      break;
    }
  }
  return { V, policy: greedyPolicy(env, V, gamma), iterations, history };
}

export function greedyPolicy(env, V, gamma) {
  return Int32Array.from({ length: env.nStates }, (_, s) => {
    if (env.isWall(s) || env.isTerminal(s)) return 0;
    let best = -Infinity;
    let arg = 0;
    for (let a = 0; a < 4; a++) {
      let q = 0;
      for (const o of env.transitions(s, a))
        q += o.p * (o.reward + (o.done ? 0 : gamma * V[o.next]));
      if (q > best + 1e-12) {
        best = q;
        arg = a;
      }
    }
    return arg;
  });
}

export function policyIteration(env, { gamma = 0.95, theta = 1e-9, maxIter = 200 } = {}) {
  let policy = new Int32Array(env.nStates);
  let V = new Float64Array(env.nStates);
  let rounds = 0;
  for (; rounds < maxIter; rounds++) {
    for (let sweep = 0; sweep < 10000; sweep++) {
      let delta = 0;
      for (let s = 0; s < env.nStates; s++) {
        if (env.isWall(s) || env.isTerminal(s)) continue;
        let v = 0;
        for (const o of env.transitions(s, policy[s]))
          v += o.p * (o.reward + (o.done ? 0 : gamma * V[o.next]));
        delta = Math.max(delta, Math.abs(v - V[s]));
        V[s] = v;
      }
      if (delta < theta) break;
    }
    const improved = greedyPolicy(env, V, gamma);
    let stable = true;
    for (let s = 0; s < env.nStates; s++)
      if (improved[s] !== policy[s]) {
        stable = false;
        break;
      }
    policy = improved;
    if (stable) {
      rounds++;
      break;
    }
  }
  return { V, policy, rounds };
}

// ---------------------------------------------------------------------------------------------
// Tabular temporal-difference control
// ---------------------------------------------------------------------------------------------
export function trainTabular(
  env,
  {
    algorithm = "q-learning",
    episodes = 500,
    alpha = 0.2,
    gamma = 0.95,
    epsilon = 1,
    epsilonMin = 0.02,
    epsilonDecay = 0.99,
    planningSteps = 0,
    seed = "td",
    onEpisode = null,
    shouldStop = null,
  } = {},
) {
  if (!["q-learning", "sarsa", "expected-sarsa"].includes(algorithm))
    throw new DataError("algorithm must be q-learning, sarsa or expected-sarsa");
  const rng = new Rng(seed);
  const Q = Array.from({ length: env.nStates }, () => new Float64Array(4));
  const model = new Map();
  let eps = epsilon;
  const choose = (s) => (rng.random() < eps ? rng.int(0, 3) : bestAction(Q[s], rng));
  const returns = [];
  const lengths = [];
  for (let ep = 1; ep <= episodes; ep++) {
    if (shouldStop?.()) break;
    let s = env.reset();
    let a = choose(s);
    let total = 0;
    let steps = 0;
    for (;;) {
      const { state: s2, reward, done, terminal } = env.step(a);
      const a2 = choose(s2);
      let target;
      if (terminal) target = reward;
      else if (algorithm === "q-learning") target = reward + gamma * Math.max(...Q[s2]);
      else if (algorithm === "sarsa") target = reward + gamma * Q[s2][a2];
      else {
        const greedy = argmax(Q[s2]);
        let ev = 0;
        for (let k = 0; k < 4; k++) ev += (k === greedy ? 1 - eps + eps / 4 : eps / 4) * Q[s2][k];
        target = reward + gamma * ev;
      }
      Q[s][a] += alpha * (target - Q[s][a]);
      if (planningSteps > 0) {
        model.set(`${s},${a}`, { s2, reward, terminal });
        const keys = [...model.keys()];
        for (let p = 0; p < planningSteps; p++) {
          const [ps, pa] = keys[rng.int(0, keys.length - 1)].split(",").map(Number);
          const m = model.get(`${ps},${pa}`);
          const t = m.terminal ? m.reward : m.reward + gamma * Math.max(...Q[m.s2]);
          Q[ps][pa] += alpha * (t - Q[ps][pa]);
        }
      }
      total += reward;
      steps++;
      s = s2;
      a = a2;
      if (done) break;
    }
    eps = Math.max(epsilonMin, eps * epsilonDecay);
    returns.push(total);
    lengths.push(steps);
    onEpisode?.({
      episode: ep,
      return: total,
      steps,
      epsilon: eps,
      movingAverage: mean(returns.slice(-25)),
    });
  }
  const V = Float64Array.from(Q, (q) => Math.max(...q));
  const policy = Int32Array.from(Q, (q) => argmax(q));
  return { Q, V, policy, returns, lengths, epsilon: eps };
}

function bestAction(q, rng) {
  let best = -Infinity;
  const ties = [];
  for (let a = 0; a < q.length; a++) {
    if (q[a] > best + 1e-12) {
      best = q[a];
      ties.length = 0;
      ties.push(a);
    } else if (Math.abs(q[a] - best) <= 1e-12) ties.push(a);
  }
  return ties[rng.int(0, ties.length - 1)];
}

// Follow a policy in the environment (no exploration) and return the visited cells.
export function rollout(env, policy, maxSteps = 100) {
  let s = env.reset();
  const path = [s];
  let total = 0;
  for (let t = 0; t < maxSteps; t++) {
    const r = env.step(policy[s]);
    total += r.reward;
    s = r.state;
    path.push(s);
    if (r.done) break;
  }
  return { path, total, reachedGoal: env.cell(s) === "G" };
}

// ---------------------------------------------------------------------------------------------
// Bandits
// ---------------------------------------------------------------------------------------------
export function runBandit({
  arms = [0.2, 0.5, 0.7],
  kind = "bernoulli",
  steps = 1000,
  algorithm = "ucb1",
  epsilon = 0.1,
  c = 2,
  lr = 0.1,
  seed = "bandit",
} = {}) {
  const rng = new Rng(seed);
  const K = arms.length;
  const pull = (k) =>
    kind === "bernoulli" ? (rng.random() < arms[k] ? 1 : 0) : rng.norm(arms[k], 1);
  const best = Math.max(...arms);
  const counts = new Float64Array(K);
  const values = new Float64Array(K);
  const alpha = new Float64Array(K).fill(1);
  const beta = new Float64Array(K).fill(1);
  const prefs = new Float64Array(K);
  let avgReward = 0;
  let regret = 0;
  const regretCurve = [];
  const choices = new Int32Array(steps);
  for (let t = 1; t <= steps; t++) {
    let k;
    if (algorithm === "epsilon-greedy")
      k = rng.random() < epsilon ? rng.int(0, K - 1) : bestAction(values, rng);
    else if (algorithm === "ucb1")
      k =
        t <= K
          ? t - 1
          : argmax(
              Float64Array.from(values, (v, i) => v + Math.sqrt((c * Math.log(t)) / counts[i])),
            );
    else if (algorithm === "thompson")
      k = argmax(
        Float64Array.from({ length: K }, (_, i) =>
          kind === "bernoulli"
            ? rng.beta(alpha[i], beta[i])
            : rng.norm(values[i], 1 / Math.sqrt(counts[i] + 1)),
        ),
      );
    else if (algorithm === "gradient") {
      const p = softmax(prefs);
      k = rng.weighted(Array.from(p));
    } else throw new DataError("algorithm must be epsilon-greedy, ucb1, thompson or gradient");
    const r = pull(k);
    counts[k]++;
    values[k] += (r - values[k]) / counts[k];
    if (kind === "bernoulli") {
      alpha[k] += r;
      beta[k] += 1 - r;
    }
    if (algorithm === "gradient") {
      const p = softmax(prefs);
      avgReward += (r - avgReward) / t;
      for (let i = 0; i < K; i++) prefs[i] += lr * (r - avgReward) * ((i === k ? 1 : 0) - p[i]);
    }
    regret += best - arms[k];
    choices[t - 1] = k;
    if (t % Math.max(1, Math.floor(steps / 200)) === 0) regretCurve.push({ step: t, regret });
  }
  return {
    counts: Array.from(counts),
    estimates: Array.from(values),
    totalRegret: regret,
    regretCurve,
    bestArm: arms.indexOf(best),
    bestArmShare: counts[arms.indexOf(best)] / steps,
  };
}

// ---------------------------------------------------------------------------------------------
// CartPole with the classic physics (Barto, Sutton & Anderson)
// ---------------------------------------------------------------------------------------------
export class CartPole {
  constructor(seed = "cartpole") {
    this.rng = new Rng(seed);
    this.gravity = 9.8;
    this.massCart = 1;
    this.massPole = 0.1;
    this.length = 0.5;
    this.forceMag = 10;
    this.tau = 0.02;
    this.thetaLimit = (12 * 2 * Math.PI) / 360;
    this.xLimit = 2.4;
    this.maxSteps = 500;
    this.stateDim = 4;
    this.nActions = 2;
    this.reset();
  }

  reset() {
    this.s = Float64Array.from({ length: 4 }, () => this.rng.uniform(-0.05, 0.05));
    this.steps = 0;
    return Float64Array.from(this.s);
  }

  step(action) {
    const [x, xDot, th, thDot] = this.s;
    const force = action === 1 ? this.forceMag : -this.forceMag;
    const total = this.massCart + this.massPole;
    const poleML = this.massPole * this.length;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    const temp = (force + poleML * thDot * thDot * sin) / total;
    const thAcc =
      (this.gravity * sin - cos * temp) /
      (this.length * (4 / 3 - (this.massPole * cos * cos) / total));
    const xAcc = temp - (poleML * thAcc * cos) / total;
    this.s = Float64Array.of(
      x + this.tau * xDot,
      xDot + this.tau * xAcc,
      th + this.tau * thDot,
      thDot + this.tau * thAcc,
    );
    this.steps++;
    const failed = Math.abs(this.s[0]) > this.xLimit || Math.abs(this.s[2]) > this.thetaLimit;
    return {
      state: Float64Array.from(this.s),
      reward: 1,
      done: failed || this.steps >= this.maxSteps,
      terminal: failed,
    };
  }
}

// REINFORCE with a linear-softmax policy and a learned linear baseline (variance reduction).
export function trainReinforce({
  episodes = 300,
  lr = 0.02,
  baselineLr = 0.05,
  gamma = 0.99,
  seed = "reinforce",
  onEpisode = null,
  shouldStop = null,
} = {}) {
  const env = new CartPole(`${seed}/env`);
  const rng = new Rng(seed);
  const D = 4;
  const W = Array.from({ length: 2 }, () =>
    Float64Array.from({ length: D + 1 }, () => rng.norm(0, 0.01)),
  );
  const wb = new Float64Array(D + 1);
  const feat = (s) => Float64Array.of(s[0] / 2.4, s[1] / 3, s[2] / 0.21, s[3] / 3, 1);
  const returns = [];
  for (let ep = 1; ep <= episodes; ep++) {
    if (shouldStop?.()) break;
    let s = env.reset();
    const traj = [];
    for (;;) {
      const f = feat(s);
      const p = softmax(Float64Array.from(W, (w) => w.reduce((a, v, i) => a + v * f[i], 0)));
      const a = rng.random() < p[1] ? 1 : 0;
      const r = env.step(a);
      traj.push({ f, a, p, r: r.reward });
      s = r.state;
      if (r.done) break;
    }
    let G = 0;
    const gs = new Array(traj.length);
    for (let t = traj.length - 1; t >= 0; t--) {
      G = traj[t].r + gamma * G;
      gs[t] = G;
    }
    const m = mean(gs);
    const sd = Math.sqrt(mean(gs.map((g) => (g - m) ** 2))) || 1;
    traj.forEach((st, t) => {
      const base = wb.reduce((a, v, i) => a + v * st.f[i], 0);
      const target = (gs[t] - m) / sd;
      const adv = target - base;
      for (let k = 0; k < 2; k++)
        for (let i = 0; i <= D; i++)
          W[k][i] += lr * adv * ((st.a === k ? 1 : 0) - st.p[k]) * st.f[i];
      for (let i = 0; i <= D; i++) wb[i] += baselineLr * adv * st.f[i];
    });
    returns.push(traj.length);
    onEpisode?.({ episode: ep, return: traj.length, movingAverage: mean(returns.slice(-20)) });
  }
  return { returns, policy: { W: W.map((w) => Array.from(w)) } };
}

// DQN with experience replay and a target network.
export function trainDQN({
  episodes = 150,
  hidden = [32, 32],
  lr = 0.001,
  gamma = 0.99,
  batchSize = 32,
  bufferSize = 5000,
  targetEvery = 200,
  epsilonStart = 1,
  epsilonEnd = 0.05,
  epsilonDecaySteps = 3000,
  warmup = 200,
  seed = "dqn",
  onEpisode = null,
  shouldStop = null,
} = {}) {
  const env = new CartPole(`${seed}/env`);
  const rng = new Rng(seed);
  const net = mlp([4, ...hidden, 2], { activation: "relu", rng: rng.fork("q") });
  const target = mlp([4, ...hidden, 2], { activation: "relu", rng: rng.fork("t") });
  const sync = () => {
    const src = [...net.namedParameters()];
    const dst = new Map(target.namedParameters());
    for (const [n, p] of src) dst.get(n).data.set(p.data);
  };
  sync();
  const params = net.parameters();
  const opt = makeOptimizer("adam", params, { lr });
  const buffer = [];
  let head = 0;
  let steps = 0;
  const norm = (s) => Float64Array.of(s[0] / 2.4, s[1] / 3, s[2] / 0.21, s[3] / 3);
  const returns = [];
  const losses = [];
  for (let ep = 1; ep <= episodes; ep++) {
    if (shouldStop?.()) break;
    let s = norm(env.reset());
    let len = 0;
    for (;;) {
      const eps = Math.max(
        epsilonEnd,
        epsilonStart - ((epsilonStart - epsilonEnd) * steps) / epsilonDecaySteps,
      );
      let a;
      if (rng.random() < eps) a = rng.int(0, 1);
      else
        a = noGrad(() => {
          const q = net.forward(fromRows([s]));
          return q.data[1] > q.data[0] ? 1 : 0;
        });
      const r = env.step(a);
      const s2 = norm(r.state);
      const tr = { s, a, r: r.reward, s2, done: r.terminal ? 1 : 0 };
      if (buffer.length < bufferSize) buffer.push(tr);
      else {
        buffer[head] = tr;
        head = (head + 1) % bufferSize;
      }
      s = s2;
      steps++;
      len++;
      if (buffer.length >= Math.max(warmup, batchSize)) {
        const batch = Array.from(
          { length: batchSize },
          () => buffer[rng.int(0, buffer.length - 1)],
        );
        const nextQ = noGrad(() => target.forward(fromRows(batch.map((b) => b.s2))));
        const targets = Float64Array.from(
          batch,
          (b, i) => b.r + (b.done ? 0 : gamma * Math.max(nextQ.data[i * 2], nextQ.data[i * 2 + 1])),
        );
        const q = net.forward(fromRows(batch.map((b) => b.s)));
        const chosen = new Tensor(
          Float64Array.from(batch, (b, i) => q.data[i * 2 + b.a]),
          [batchSize, 1],
        );
        // Gradient only flows through the taken action: build the loss on a masked copy of q.
        const mask = new Tensor(
          Float64Array.from({ length: batchSize * 2 }, (_, k) =>
            k % 2 === batch[Math.floor(k / 2)].a ? 1 : 0,
          ),
          [batchSize, 2],
        );
        const qa = q.mul(mask).sum(1, true);
        const loss = huber(qa, new Tensor(targets, [batchSize, 1]), 1);
        opt.zeroGrad();
        loss.backward();
        clipGradNorm(params, 10);
        opt.step();
        losses.push(loss.item());
        void chosen;
      }
      if (steps % targetEvery === 0) sync();
      if (r.done) break;
    }
    returns.push(len);
    onEpisode?.({
      episode: ep,
      return: len,
      epsilon: Math.max(
        epsilonEnd,
        epsilonStart - ((epsilonStart - epsilonEnd) * steps) / epsilonDecaySteps,
      ),
      movingAverage: mean(returns.slice(-20)),
      loss: losses.length ? mean(losses.slice(-50)) : null,
    });
  }
  return { returns, net, evaluate: (n = 5) => evaluateGreedy(net, n, `${seed}/eval`) };
}

function evaluateGreedy(net, episodes, seed) {
  const env = new CartPole(seed);
  const out = [];
  for (let e = 0; e < episodes; e++) {
    let s = env.reset();
    for (;;) {
      const a = noGrad(() => {
        const q = net.forward(
          fromRows([Float64Array.of(s[0] / 2.4, s[1] / 3, s[2] / 0.21, s[3] / 3)]),
        );
        return q.data[1] > q.data[0] ? 1 : 0;
      });
      const r = env.step(a);
      s = r.state;
      if (r.done) {
        out.push(env.steps);
        break;
      }
    }
  }
  return mean(out);
}
