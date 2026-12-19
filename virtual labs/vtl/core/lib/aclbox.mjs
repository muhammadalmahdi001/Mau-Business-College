// Exact ACL analysis by box algebra.
// A rule matches a 4-D box: source address range x destination address range x protocol {tcp,udp,icmp} x destination port range.
// "Is rule B shadowed?" is therefore the exact question "is box B a subset of the UNION of the earlier boxes?", answered by
// subtracting each earlier box from B in turn (a box minus a box is at most 8 boxes). Nothing is sampled or approximated.
import { need, parseCidr, n2ip } from "./../util.mjs";

export const PROTO = { tcp: [0, 0], udp: [1, 1], icmp: [2, 2], ip: [0, 2] };
const PNAME = ["tcp", "udp", "icmp"];
const MAX_BOXES = 30000;

export const parseAddr = (s) => {
  s = String(s).trim();
  if (s === "any") s = "0.0.0.0/0";
  else if (s.startsWith("host ")) s = s.slice(5).trim() + "/32";
  else if (!s.includes("/")) s += "/32";
  const c = parseCidr(s);
  return { net: c.net, bcast: c.bcast, len: c.len, mask: c.mask };
};
export const parsePort = (p) => {
  if (p === undefined || p === null || p === "") return null;
  let lo, hi;
  if (typeof p === "number") lo = hi = p;
  else if (typeof p === "string" && /^\d+$/.test(p.trim())) lo = hi = +p;
  else if (typeof p === "string" && /^\d+\s*-\s*\d+$/.test(p.trim()))
    [lo, hi] = p.split("-").map((x) => +x);
  else if (typeof p === "object" && Number.isInteger(p.from) && Number.isInteger(p.to)) {
    lo = p.from;
    hi = p.to;
  } else need(false, `port must be a number, "lo-hi" or {from,to} (got ${JSON.stringify(p)})`);
  need(
    Number.isInteger(lo) && Number.isInteger(hi) && lo >= 1 && hi <= 65535 && lo <= hi,
    `port range must satisfy 1 <= from <= to <= 65535 (got ${lo}-${hi})`,
  );
  return [lo, hi];
};

// box = [[srcLo,srcHi],[dstLo,dstHi],[protoLo,protoHi],[portLo,portHi]]
export const boxOf = (S, D, proto, port) => [
  [S.net, S.bcast],
  [D.net, D.bcast],
  PROTO[proto],
  port || [0, 65535],
];
const inter = (a, b) => {
  const o = [];
  for (let d = 0; d < 4; d++) {
    const lo = Math.max(a[d][0], b[d][0]),
      hi = Math.min(a[d][1], b[d][1]);
    if (lo > hi) return null;
    o.push([lo, hi]);
  }
  return o;
};
const sub = (b, a) => {
  // b minus a  -> disjoint boxes
  const x = inter(b, a);
  if (!x) return [b];
  const out = [],
    cur = b.map((r) => [...r]);
  for (let d = 0; d < 4; d++) {
    if (cur[d][0] < x[d][0]) {
      const p = cur.map((r) => [...r]);
      p[d] = [cur[d][0], x[d][0] - 1];
      out.push(p);
    }
    if (cur[d][1] > x[d][1]) {
      const p = cur.map((r) => [...r]);
      p[d] = [x[d][1] + 1, cur[d][1]];
      out.push(p);
    }
    cur[d] = [x[d][0], x[d][1]];
  }
  return out;
};
const vol = (b) => b.reduce((v, r) => v * BigInt(r[1] - r[0] + 1), 1n);
const volAll = (bs) => bs.reduce((s, b) => s + vol(b), 0n);
const contains = (a, b) => a.every((r, d) => r[0] <= b[d][0] && r[1] >= b[d][1]);
const pct = (part, whole) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100);
export const witness = (b) => {
  const p = b[2][0];
  return {
    proto: PNAME[p],
    src: n2ip(b[0][0]),
    dst: n2ip(b[1][0]),
    port: b[3][0] === 0 && b[3][1] === 65535 ? undefined : b[3][0],
  };
};

// Subtract a list of boxes (in order) from `start`; returns what is left plus, per subtracted box, the part it took.
const peel = (start, cutters) => {
  let rest = [start],
    taken = [];
  for (const c of cutters) {
    const next = [],
      took = [];
    for (const r of rest) {
      const x = inter(r, c.box);
      if (x) took.push(x);
      for (const p of sub(r, c.box)) next.push(p);
    }
    need(
      next.length <= MAX_BOXES,
      `ACL is too intricate to analyse exactly (more than ${MAX_BOXES} fragments); split it into smaller ACLs`,
    );
    taken.push({ rule: c, took });
    rest = next;
    if (!rest.length) {
      break;
    }
  }
  return { rest, taken: taken.filter((t) => t.took.length) };
};

// rules: [{n, action, proto, S, D, port, box}]  (already validated)
export const analyse = (R) => {
  const findings = [],
    correlations = [],
    detail = [];
  R.forEach((b, bi) => {
    const earlier = R.slice(0, bi),
      later = R.slice(bi + 1),
      total = vol(b.box);
    const { rest: live, taken } = peel(b.box, earlier);
    const coveredBy = taken.map((t) => ({
      rule: t.rule.n,
      action: t.rule.action,
      share: pct(volAll(t.took), total),
    }));
    const row = {
      rule: b.n,
      action: b.action,
      matchesFirst: live.length ? witness(live[0]) : null,
      effectiveSharePct: pct(volAll(live), total),
      coveredBy,
      status: "ACTIVE",
    };
    if (!live.length) {
      const opposite = taken.filter((t) => t.rule.action !== b.action).map((t) => t.rule.n),
        by = taken.map((t) => t.rule.n);
      const single =
        taken.length === 1 &&
        contains(taken[0].rule.box, b.box) &&
        contains(b.box, taken[0].rule.box);
      const type = opposite.length ? "SHADOWED-CONFLICT" : single ? "DUPLICATE" : "REDUNDANT";
      row.status = type;
      findings.push({
        rule: b.n,
        type,
        by: by[0],
        byAll: by,
        viaUnion: taken.length > 1,
        effect: opposite.length
          ? `Rule ${b.n} (${b.action}) can NEVER match: every packet it describes is already decided earlier, and rule${opposite.length > 1 ? "s" : ""} ${opposite.join(", ")} decide${opposite.length > 1 ? "" : "s"} the opposite way. This is almost certainly a mistake.`
          : `Rule ${b.n} never changes the outcome: the packets it describes are already ${b.action === "permit" ? "permitted" : "denied"} by ${taken.length > 1 ? `the combination of rules ${by.join(", ")}` : `rule ${by[0]}`}.`,
      });
    } else {
      // downstream redundancy: would the traffic this rule really decides get the same verdict from later rules / implicit deny?
      let rest = live,
        same = true,
        who = [];
      for (const c of later) {
        const nx = [],
          tookAny = [];
        for (const r of rest) {
          const x = inter(r, c.box);
          if (x) tookAny.push(x);
          for (const p of sub(r, c.box)) nx.push(p);
        }
        need(nx.length <= MAX_BOXES, "ACL is too intricate to analyse exactly");
        if (tookAny.length) {
          who.push(c.n);
          if (c.action !== b.action) same = false;
        }
        rest = nx;
        if (!rest.length) break;
      }
      if (rest.length && b.action === "permit") same = false; // leftover falls to the implicit deny
      if (same) {
        row.status = "REDUNDANT-DOWNSTREAM";
        findings.push({
          rule: b.n,
          type: "REDUNDANT-DOWNSTREAM",
          by: who[0],
          byAll: who,
          viaUnion: who.length > 1,
          effect: `Removing rule ${b.n} would change nothing: the packets it decides would get the same verdict (${b.action}) from ${who.length ? `rule${who.length > 1 ? "s" : ""} ${who.join(", ")}${rest.length ? " and the implicit deny" : ""}` : "the implicit deny"}. Keep it only if you need its hit counter or logging.`,
        });
      }
      // correlation: partial overlap with an earlier opposite rule where neither contains the other
      for (const a of earlier)
        if (
          a.action !== b.action &&
          inter(a.box, b.box) &&
          !contains(a.box, b.box) &&
          !contains(b.box, a.box)
        )
          correlations.push({
            rules: [a.n, b.n],
            note: `Rules ${a.n} (${a.action}) and ${b.n} (${b.action}) overlap but neither contains the other: swapping them changes which packets are permitted.`,
          });
    }
    detail.push(row);
  });
  return { findings, correlations, detail };
};

// First-match evaluation of one packet against the rules (used for the packet tester and as the oracle in tests).
export const evaluate = (R, pkt) => {
  const proto = PROTO[pkt.proto]?.[0];
  need(proto !== undefined && pkt.proto !== "ip", `packet proto must be tcp|udp|icmp`);
  const s = parseAddr(pkt.src).net,
    d = parseAddr(pkt.dst).net,
    port = pkt.proto === "icmp" ? 0 : Number(pkt.port ?? 0);
  for (const r of R) {
    const [sb, db, pb, tb] = r.box;
    if (
      s >= sb[0] &&
      s <= sb[1] &&
      d >= db[0] &&
      d <= db[1] &&
      proto >= pb[0] &&
      proto <= pb[1] &&
      (pkt.proto === "icmp" || (port >= tb[0] && port <= tb[1]))
    )
      return { action: r.action, rule: r.n };
  }
  return { action: "deny", rule: null };
};
