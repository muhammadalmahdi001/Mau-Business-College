import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
export default svc({
  id: "IPL-021",
  lab: "IPLAB",
  title: "Configuration backup & version comparison",
  summary:
    "LCS-based diff of two device configs with per-interface semantic summary and fingerprints, so students can verify backups and restores.",
  fields: [
    f(
      "before",
      "area",
      "hostname SW1\ninterface Gi0/1\n ip address 10.0.0.1 255.255.255.0\n no shutdown\nip route 0.0.0.0 0.0.0.0 10.0.0.254",
    ),
    f(
      "after",
      "area",
      "hostname SW1\ninterface Gi0/1\n ip address 10.0.0.2 255.255.255.0\n shutdown\nip route 0.0.0.0 0.0.0.0 10.0.0.254\nntp server 10.0.0.9",
    ),
  ],
  run(i) {
    const A = String(i.before)
        .split("\n")
        .map((s) => s.trimEnd()),
      B = String(i.after)
        .split("\n")
        .map((s) => s.trimEnd()),
      L = Array.from({ length: A.length + 1 }, () => Array(B.length + 1).fill(0));
    for (let x = A.length - 1; x >= 0; x--)
      for (let y = B.length - 1; y >= 0; y--)
        L[x][y] = A[x] === B[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
    const d = [];
    let x = 0,
      y = 0;
    while (x < A.length && y < B.length) {
      if (A[x] === B[y]) {
        x++;
        y++;
      } else if (L[x + 1][y] >= L[x][y + 1]) d.push({ op: "-", line: A[x++] });
      else d.push({ op: "+", line: B[y++] });
    }
    while (x < A.length) d.push({ op: "-", line: A[x++] });
    while (y < B.length) d.push({ op: "+", line: B[y++] });
    const blocks = (T) => {
        const m = {};
        let cur = "global";
        for (const l of T) {
          if (/^interface /.test(l)) cur = l;
          else if (!/^\s/.test(l) && l) cur = "global";
          (m[cur] ||= []).push(l.trim());
        }
        return m;
      },
      ba = blocks(A),
      bb = blocks(B),
      changed = [...new Set([...Object.keys(ba), ...Object.keys(bb)])].filter(
        (k) => JSON.stringify(ba[k]) !== JSON.stringify(bb[k]),
      );
    return {
      identical: d.length === 0,
      added: d.filter((z) => z.op === "+").length,
      removed: d.filter((z) => z.op === "-").length,
      diff: d,
      sectionsChanged: changed,
      fingerprintBefore: sha(A.join("\n")).slice(0, 16),
      fingerprintAfter: sha(B.join("\n")).slice(0, 16),
      riskNotes: d
        .filter((z) => z.op === "+" && /shutdown/.test(z.line) && !/no shutdown/.test(z.line))
        .map((z) => "An interface is being shut down: confirm a rollback plan exists"),
    };
  },
});
