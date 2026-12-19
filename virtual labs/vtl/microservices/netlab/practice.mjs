// Subnetting practice. Addressing arithmetic is the skill every networking unit assumes, so the lab can generate unlimited exercises.
// Problems are produced from a seed with a deterministic generator; the server never has to store answers, because marking simply
// regenerates the same exercise from the same seed and compares. Every wrong answer comes back with a worked solution.
import {
  makeRng,
  need,
  n2ip,
  ip2n,
  networkOf,
  broadcastOf,
  hostCount,
  firstHost,
  lastHost,
  lenToMask,
  wildcardOf,
  cidrText,
  aggregate,
  supernet,
  inSubnet,
  isIp,
  round,
} from "./addr.mjs";

export const TYPES = ["subnet", "mask", "which-subnet", "summarise", "host-prefix", "binary"];
const MAX_QUESTIONS = 20;

const pick = (rng, a) => a[Math.floor(rng() * a.length)];
const between = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const octets = (n) => n2ip(n);
const bin = (ip) =>
  n2ip(ip)
    .split(".")
    .map((o) => Number(o).toString(2).padStart(8, "0"))
    .join(".");

const privateIp = (rng) => {
  const kind = between(rng, 0, 2);
  if (kind === 0)
    return ip2n(`10.${between(rng, 0, 255)}.${between(rng, 0, 255)}.${between(rng, 1, 254)}`);
  if (kind === 1)
    return ip2n(`172.${between(rng, 16, 31)}.${between(rng, 0, 255)}.${between(rng, 1, 254)}`);
  return ip2n(`192.168.${between(rng, 0, 255)}.${between(rng, 1, 254)}`);
};

// Each generator returns {prompt, fields:[names], answers:{field: string}, explanation}.
const GENERATORS = {
  subnet(rng, level) {
    const len =
      level === "easy"
        ? pick(rng, [8, 16, 24])
        : level === "hard"
          ? between(rng, 17, 30)
          : between(rng, 20, 29);
    const ip = privateIp(rng);
    const net = networkOf(ip, len);
    const bc = broadcastOf(ip, len);
    return {
      prompt: `Host ${n2ip(ip)}/${len}: find the subnet it belongs to.`,
      fields: ["network", "broadcast", "firstHost", "lastHost", "usableHosts"],
      answers: {
        network: n2ip(net),
        broadcast: n2ip(bc),
        firstHost: n2ip(firstHost(net, len)),
        lastHost: n2ip(lastHost(net, len)),
        usableHosts: String(hostCount(len)),
      },
      explanation: `Mask ${lenToMask(len)}. Keep the ${len} network bits and zero the ${32 - len} host bits: network ${n2ip(net)}. Set all host bits to 1: broadcast ${n2ip(bc)}. Usable hosts = 2^${32 - len} - 2 = ${hostCount(len)}, from ${n2ip(firstHost(net, len))} to ${n2ip(lastHost(net, len))}.`,
    };
  },

  mask(rng) {
    const len = between(rng, 8, 30);
    if (rng() < 0.5) {
      return {
        prompt: `Write /${len} as a dotted subnet mask and as an ACL wildcard mask.`,
        fields: ["mask", "wildcard"],
        answers: { mask: lenToMask(len), wildcard: n2ip(wildcardOf(len)) },
        explanation: `${len} one-bits then ${32 - len} zero-bits give ${lenToMask(len)}. The wildcard is the bitwise inverse: ${n2ip(wildcardOf(len))}.`,
      };
    }
    return {
      prompt: `What is the prefix length of the mask ${lenToMask(len)}?`,
      fields: ["prefix"],
      answers: { prefix: String(len) },
      explanation: `Count the one-bits of ${lenToMask(len)}: ${len}.`,
    };
  },

  "which-subnet"(rng) {
    const len = between(rng, 24, 28);
    const base = ip2n(
      `${pick(rng, [10, 172, 192])}.${between(rng, 16, 31)}.${between(rng, 0, 255)}.0`,
    );
    const size = 2 ** (32 - len);
    const subnets = Array.from({ length: 4 }, (_, i) =>
      networkOf((base & 0xffffff00) + i * size, len),
    );
    const answer = between(rng, 0, 3);
    const host = subnets[answer] + between(rng, 1, size - 2);
    return {
      prompt: `Which subnet contains ${n2ip(host)}? Answer with its letter.\n${subnets.map((s, i) => `${"ABCD"[i]}) ${cidrText(s, len)}`).join("\n")}`,
      fields: ["choice"],
      answers: { choice: "ABCD"[answer] },
      explanation: `Each subnet holds ${size} addresses. ${n2ip(host)} falls between ${n2ip(subnets[answer])} and ${n2ip(subnets[answer] + size - 1)}, which is ${"ABCD"[answer]}) ${cidrText(subnets[answer], len)}.`,
    };
  },

  summarise(rng) {
    const count = pick(rng, [2, 4, 8]);
    const bits = Math.log2(count);
    const baseThird = between(rng, 0, 255 / count - 1) * count;
    const second = between(rng, 0, 255);
    const nets = Array.from({ length: count }, (_, i) => ip2n(`10.${second}.${baseThird + i}.0`));
    const len = 24 - bits;
    const s = supernet(nets.map((n) => ({ net: n, len: 24 })));
    return {
      prompt: `Summarise these ${count} networks into one route:\n${nets.map((n) => `${n2ip(n)}/24`).join("\n")}`,
      fields: ["summary"],
      answers: { summary: `${n2ip(s.net)}/${s.len}` },
      explanation: `The third octets ${baseThird}..${baseThird + count - 1} share their top ${8 - bits} bits, so ${bits} bits of the third octet join the host part: ${n2ip(s.net)}/${len}.`,
    };
  },

  "host-prefix"(rng) {
    const hosts = pick(rng, [2, 5, 12, 25, 50, 100, 200, 500, 1000, 2000]);
    let len = 32;
    // classic teaching rule: usable = 2^h - 2 (the /31 point-to-point exception is not part of this exercise)
    while (len > 0 && 2 ** (32 - len) - 2 < hosts) len--;
    const usable = 2 ** (32 - len) - 2;
    return {
      prompt: `What is the longest prefix (smallest subnet) that fits ${hosts} hosts, and how many usable addresses does it have?`,
      fields: ["prefix", "usableHosts"],
      answers: { prefix: String(len), usableHosts: String(usable) },
      explanation: `Need 2^h - 2 >= ${hosts}, so h = ${32 - len} host bits. The prefix is 32 - ${32 - len} = /${len}, with ${usable} usable addresses.`,
    };
  },

  binary(rng) {
    const ip = privateIp(rng);
    return {
      prompt: `Write ${n2ip(ip)} in binary, as four 8-bit groups separated by dots.`,
      fields: ["binary"],
      answers: { binary: bin(ip) },
      explanation: `Convert each octet separately: ${n2ip(ip)
        .split(".")
        .map((o) => `${o} = ${Number(o).toString(2).padStart(8, "0")}`)
        .join(", ")}.`,
    };
  },
};

const normalise = (field, v) => {
  const s = String(v ?? "").trim();
  if (field === "choice") return s.toUpperCase().slice(0, 1);
  if (field === "summary") return s.replace(/\s+/g, "");
  if (field === "usableHosts" || field === "prefix")
    return s.replace(/^\/+/, "").replace(/[,\s]/g, "");
  return s.replace(/\s+/g, "");
};

export const generate = ({ type, count = 5, seed, level = "medium" }) => {
  need(
    TYPES.includes(type) || type === "mixed",
    `type must be one of: ${[...TYPES, "mixed"].join(", ")}`,
  );
  need(
    Number.isInteger(count) && count >= 1 && count <= MAX_QUESTIONS,
    `count must be 1-${MAX_QUESTIONS}`,
  );
  need(["easy", "medium", "hard"].includes(level), "level must be easy, medium or hard");
  need(Number.isInteger(seed) && seed >= 1 && seed <= 2 ** 31, "seed must be a positive integer");
  const rng = makeRng(seed);
  const items = [];
  for (let i = 0; i < count; i++) {
    const t = type === "mixed" ? pick(rng, TYPES) : type;
    const g = GENERATORS[t](rng, level);
    items.push({ id: `q${i + 1}`, type: t, ...g });
  }
  return items;
};

export const publicQuestions = (items) =>
  items.map((q) => ({ id: q.id, type: q.type, prompt: q.prompt, fields: q.fields }));

export const mark = (params, answers) => {
  need(
    answers && typeof answers === "object" && !Array.isArray(answers),
    "answers must be an object {q1:{field:value}}",
  );
  const items = generate(params);
  let score = 0;
  let max = 0;
  const results = items.map((q) => {
    const given = answers[q.id] || {};
    const correct = {};
    let right = 0;
    for (const f of q.fields) {
      max++;
      const ok = normalise(f, given[f]) === normalise(f, q.answers[f]);
      correct[f] = ok;
      if (ok) {
        right++;
        score++;
      }
    }
    return {
      id: q.id,
      type: q.type,
      correct,
      allCorrect: right === q.fields.length,
      expected: right === q.fields.length ? undefined : q.answers,
      explanation: right === q.fields.length ? undefined : q.explanation,
    };
  });
  return { score, max, percent: max ? round((100 * score) / max, 1) : 0, results };
};

export const newSeed = () => 1 + Math.floor(Math.random() * 2_000_000_000);
