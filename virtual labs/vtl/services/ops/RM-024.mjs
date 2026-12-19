import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "RM-024",
  lab: "RMLAB",
  title: "Preservation package (BagIt-style) manifest validation",
  summary:
    "Validates a BagIt-style package: bag-info Payload-Oxum (octets.files), per-file checksums, required metadata, unlisted payload files, and path-safety.",
  fields: [
    f("bagInfo", "json", {
      "Source-Organization": "Training Archive",
      "Bagging-Date": "2026-10-24",
      "Payload-Oxum": "31.2",
    }),
    f("payload", "json", [
      { path: "data/a.txt", text: "Letter one." },
      { path: "data/b.txt", text: "Letter number two." },
      { path: "data/../secret.txt", text: "x" },
    ]),
    f(
      "manifest",
      "text",
      "2d1316e017dc5c19878be827d469a111076403149a1f48a97131f576d78d34f4  data/a.txt\n2f8579b2d93b5c0a3fdbead38e2ab4bf1696a57a2f3b0e7333c7eee2fba992a8  data/b.txt",
    ),
  ],
  run(i) {
    const lines = String(i.manifest)
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const [h, ...p] = l.split(/\s+/);
          return { h: h.toLowerCase(), path: p.join(" ") };
        }),
      P = Object.fromEntries(i.payload.map((x) => [x.path, x])),
      issues = [];
    for (const k of ["Source-Organization", "Bagging-Date", "Payload-Oxum"])
      if (!i.bagInfo[k]) issues.push({ sev: "error", msg: `bag-info missing ${k}` });
    for (const x of i.payload)
      if (/(^|\/)\.\.(\/|$)|^\//.test(x.path))
        issues.push({ sev: "error", msg: `Unsafe path "${x.path}" (path traversal)` });
    const res = lines.map((l) => {
      const x = P[l.path];
      if (!x) return { path: l.path, status: "MISSING" };
      const h = crypto.createHash("sha256").update(x.text).digest("hex");
      return { path: l.path, status: h === l.h ? "OK" : "CHECKSUM MISMATCH" };
    });
    const listed = new Set(lines.map((l) => l.path));
    i.payload
      .filter((x) => !listed.has(x.path))
      .forEach((x) =>
        issues.push({ sev: "error", msg: `Payload file not in manifest: ${x.path}` }),
      );
    const ok = i.payload.filter((x) => !/\.\./.test(x.path)),
      oct = sum(ok.map((x) => Buffer.byteLength(x.text))),
      oxum = `${oct}.${ok.length}`;
    if (i.bagInfo["Payload-Oxum"] && i.bagInfo["Payload-Oxum"] !== oxum)
      issues.push({
        sev: "error",
        msg: `Payload-Oxum declares ${i.bagInfo["Payload-Oxum"]} but payload is ${oxum}`,
      });
    res
      .filter((r) => r.status !== "OK")
      .forEach((r) => issues.push({ sev: "error", msg: `${r.path}: ${r.status}` }));
    return {
      fileResults: res,
      computedOxum: oxum,
      issues,
      valid: !issues.length,
      note: "Training validator following the BagIt idea (RFC 8493); use a full BagIt tool for production.",
    };
  },
});
