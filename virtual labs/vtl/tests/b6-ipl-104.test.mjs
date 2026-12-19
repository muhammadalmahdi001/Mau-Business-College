import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { call } from "./helpers.mjs";
import { createApp } from "../core/app.mjs";
import { rng } from "../core/util.mjs";

// ---------- INDEPENDENT ORACLE: enumerate every packet of a tiny universe and apply first-match semantics by hand ----------
const ipn = (s) => s.split(".").reduce((a, x) => a * 256 + +x, 0);
const inNet = (addr, cidr) => {
  if (cidr === "any") return true;
  const [b, l] = cidr.split("/");
  const len = +l,
    sh = 2 ** (32 - len);
  return Math.floor(addr / sh) === Math.floor(ipn(b) / sh);
};
const PORTS = [1, 2, 3, 4, 5, 6, 1000],
  PROTOS = ["tcp", "udp", "icmp"];
const ADDRS = [...Array.from({ length: 16 }, (_, k) => "10.0.0." + k), "10.0.0.16"]; // 10.0.0.0/28 plus one address outside it
const rangeOf = (p) =>
  p === undefined || p === null
    ? [0, 99999]
    : typeof p === "number"
      ? [p, p]
      : p.split("-").map(Number);
const matches = (r, k) =>
  (r.proto === "ip" || r.proto === k.proto) &&
  inNet(ipn(k.src), r.src) &&
  inNet(ipn(k.dst), r.dst) &&
  (k.proto === "icmp" || (k.port >= rangeOf(r.port)[0] && k.port <= rangeOf(r.port)[1]));
const universe = [];
for (const s of ADDRS)
  for (const d of ADDRS)
    for (const p of PROTOS)
      for (const port of p === "icmp" ? [0] : PORTS)
        universe.push({ src: s, dst: d, proto: p, port });
const firstMatch = (rules, k, skip = -1) => {
  for (let i = 0; i < rules.length; i++) if (i !== skip && matches(rules[i], k)) return i;
  return -1;
};
const verdict = (rules, k, skip = -1) => {
  const i = firstMatch(rules, k, skip);
  return i < 0 ? "deny" : rules[i].action;
};

const genRules = (rand, n) =>
  Array.from({ length: n }, () => {
    const proto = rand.pick(["ip", "tcp", "udp", "icmp", "tcp", "udp"]);
    const net = () =>
      rand.pick([
        "any",
        "10.0.0.0/28",
        "10.0.0.0/29",
        "10.0.0.8/29",
        "10.0.0.0/30",
        "10.0.0.4/30",
        "10.0.0.8/30",
        "10.0.0.12/30",
        "10.0.0.5/32",
        "10.0.0.9/32",
        "10.0.0.3/32",
      ]);
    const r = { action: rand.pick(["permit", "deny"]), proto, src: net(), dst: net() };
    if (proto === "tcp" || proto === "udp") {
      const t = rand.int(0, 3);
      if (t === 1) r.port = rand.int(1, 5);
      else if (t === 2) {
        const a = rand.int(1, 4);
        r.port = `${a}-${a + rand.int(0, 2)}`;
      }
    }
    return r;
  });

test("IPL-104 exact analysis agrees with brute-force enumeration on 400 random ACLs (shadowed, conflict, redundant-downstream)", async () => {
  const rand = rng("ipl-104-oracle");
  let shadowedSeen = 0,
    unionSeen = 0,
    downstreamSeen = 0;
  for (let t = 0; t < 400; t++) {
    const rules = genRules(rand, rand.int(2, 9));
    const out = await call("IPL-104", { rules, packets: [] });
    for (let b = 0; b < rules.length; b++) {
      // ground truth for rule b+1
      let first = 0,
        differs = 0;
      const hit = [];
      for (const k of universe)
        if (firstMatch(rules, k) === b) {
          first++;
          hit.push(k);
        }
      const shadowed = first === 0;
      const downstream = !shadowed && hit.every((k) => verdict(rules, k, b) === rules[b].action);
      const f = out.findings.find((x) => x.rule === b + 1);
      if (shadowed) {
        shadowedSeen++;
        assert.ok(
          f && ["DUPLICATE", "REDUNDANT", "SHADOWED-CONFLICT"].includes(f.type),
          `rule ${b + 1} should be shadowed in ${JSON.stringify(rules)}`,
        );
        // conflict iff some earlier rule that overlaps the shadowed rule decides the opposite way
        const opp = rules
          .slice(0, b)
          .some(
            (a, ai) =>
              a.action !== rules[b].action &&
              universe.some((k) => matches(rules[b], k) && firstMatch(rules, k) === ai),
          );
        assert.equal(f.type === "SHADOWED-CONFLICT", opp, `conflict classification, rule ${b + 1}`);
        // `by` must name rules that really win some of the shadowed rule's packets
        for (const n of f.byAll)
          assert.ok(
            universe.some((k) => matches(rules[b], k) && firstMatch(rules, k) === n - 1),
            "listed blocker really wins packets",
          );
        if (f.viaUnion) unionSeen++;
      } else {
        assert.ok(
          !f || f.type === "REDUNDANT-DOWNSTREAM",
          `rule ${b + 1} is live but was reported ${f && f.type}`,
        );
        assert.equal(
          !!f,
          downstream,
          `downstream redundancy, rule ${b + 1} of ${JSON.stringify(rules)}`,
        );
        if (downstream) downstreamSeen++;
        // the witness packet really is decided by this rule
        const w = out.rules[b].matchesFirst;
        assert.ok(w, "live rule must carry a witness");
        const k = {
          src: w.src,
          dst: w.dst,
          proto: w.proto,
          port: w.proto === "icmp" ? 0 : (w.port ?? 0),
        };
        assert.equal(
          firstMatch(rules, k),
          b,
          `witness ${JSON.stringify(w)} is first-matched by rule ${b + 1}`,
        );
      }
    }
  }
  assert.ok(
    shadowedSeen > 150 && unionSeen > 10 && downstreamSeen > 50,
    `oracle must exercise the hard cases: ${shadowedSeen}/${unionSeen}/${downstreamSeen}`,
  );
});

test("IPL-104 union shadowing that single-rule comparison missed: two /25 halves shadow a later /24", async () => {
  const r = await call("IPL-104", {
    rules: [
      { action: "deny", proto: "ip", src: "10.9.0.0/25", dst: "any" },
      { action: "deny", proto: "ip", src: "10.9.0.128/25", dst: "any" },
      { action: "permit", proto: "tcp", src: "10.9.0.0/24", dst: "10.1.1.1/32", port: 22 },
    ],
  });
  const f = r.findings.find((x) => x.rule === 3);
  assert.equal(f.type, "SHADOWED-CONFLICT");
  assert.deepEqual(f.byAll, [1, 2]);
  assert.equal(f.viaUnion, true);
  assert.equal(r.rules[2].matchesFirst, null);
  assert.match(r.verdict, /^FAIL/);
});
test("IPL-104 port ranges: adjacent ranges together cover a wider one; one missing port keeps it alive with a witness on that port", async () => {
  const mk = (second) => [
    { action: "permit", proto: "tcp", src: "any", dst: "10.0.0.1/32", port: "1-100" },
    { action: "permit", proto: "tcp", src: "any", dst: "10.0.0.1/32", port: second },
    { action: "permit", proto: "tcp", src: "any", dst: "10.0.0.1/32", port: "1-200" },
  ];
  const full = await call("IPL-104", { rules: mk("101-150") });
  assert.equal(
    full.findings.some((x) => x.rule === 3),
    false,
  ); // 151-200 still live
  const covered = await call("IPL-104", {
    rules: [
      ...mk("101-200").slice(0, 2),
      { action: "permit", proto: "tcp", src: "10.0.0.0/24", dst: "10.0.0.1/32", port: "50-150" },
    ],
  });
  assert.equal(covered.findings.find((x) => x.rule === 3).type, "REDUNDANT");
  assert.match(full.config, /range 1 100/);
  const gap = await call("IPL-104", { rules: mk("102-200") });
  assert.equal(gap.rules[2].matchesFirst.port, 101);
});
test("IPL-104 packet tester follows first match and implicit deny", async () => {
  const r = await call("IPL-104");
  const v = r.evaluation.map((e) => [e.verdict, e.matchedRule]);
  assert.deepEqual(v, [
    ["permit", 1],
    ["deny", 2],
    ["deny", 2],
    ["deny", null],
  ]); // 10.1.10.5 is inside 10.1.0.0/16 deny (rule 2) before rule 4
});
test("IPL-104 correlation: partially overlapping opposite rules are listed but do not fail the ACL", async () => {
  const r = await call("IPL-104", {
    rules: [
      { action: "permit", proto: "tcp", src: "10.0.0.0/24", dst: "any", port: "1-100" },
      { action: "deny", proto: "tcp", src: "10.0.0.0/16", dst: "any", port: "50-200" },
      { action: "permit", proto: "ip", src: "any", dst: "any" },
    ],
  });
  assert.deepEqual(r.correlations[0].rules, [1, 2]);
  assert.equal(r.clean, true);
});
test("IPL-104 invalid input is rejected with a message naming the rule", async () => {
  await assert.rejects(
    () =>
      call("IPL-104", {
        rules: [{ action: "permit", proto: "ip", src: "any", dst: "any", port: 80 }],
      }),
    /rule 1: port only valid/,
  );
  await assert.rejects(
    () =>
      call("IPL-104", {
        rules: [{ action: "permit", proto: "tcp", src: "any", dst: "any", port: "90-80" }],
      }),
    /rule 1: port range/,
  );
  await assert.rejects(
    () => call("IPL-104", { rules: [{ action: "allow", proto: "tcp", src: "any", dst: "any" }] }),
    /action must be/,
  );
  await assert.rejects(
    () =>
      call("IPL-104", {
        rules: [{ action: "permit", proto: "tcp", src: "10.0.0.0/33", dst: "any" }],
      }),
    /Invalid CIDR/,
  );
});
test("IPL-104 scales: 150 rules analysed exactly in well under a few seconds", async () => {
  const rand = rng("scale");
  const rules = Array.from({ length: 150 }, (_, k) => ({
    action: k % 2 ? "deny" : "permit",
    proto: "tcp",
    src: `10.${rand.int(0, 3)}.${rand.int(0, 15)}.0/24`,
    dst: `172.16.${rand.int(0, 7)}.0/24`,
    port: rand.int(1, 8),
  }));
  const t0 = Date.now();
  const r = await call("IPL-104", { rules, packets: [] });
  assert.equal(r.ruleCount, 150);
  assert.ok(Date.now() - t0 < 5000);
});
test("IPL-104 runs as its own HTTP service (standalone gateway) and returns the exact analysis", async () => {
  const { server } = await createApp({
    only: ["IPL-104"],
    dataDir: (await import("node:fs")).mkdtempSync(
      (await import("node:os")).tmpdir() + "/vtl-svc-",
    ),
  });
  await new Promise((ok) => server.listen(0, ok));
  const port = server.address().port;
  try {
    const login = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "student1", password: "vtl-dev" }),
    }).then((r) => r.json());
    const token = login.token || login.accessToken;
    assert.ok(token, "login token");
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/services/IPL-104/run`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({
        input: {
          rules: [
            { action: "deny", proto: "ip", src: "10.9.0.0/25", dst: "any" },
            { action: "deny", proto: "ip", src: "10.9.0.128/25", dst: "any" },
            { action: "permit", proto: "tcp", src: "10.9.0.0/24", dst: "any", port: 22 },
          ],
        },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const out = body.result || body.output || body;
    assert.equal(out.findings.find((x) => x.rule === 3).type, "SHADOWED-CONFLICT");
  } finally {
    server.close();
  }
});
