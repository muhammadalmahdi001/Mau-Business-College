import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
const MAGIC = [
    ["PDF", [0x25, 0x50, 0x44, 0x46]],
    ["PNG", [0x89, 0x50, 0x4e, 0x47]],
    ["JPEG", [0xff, 0xd8, 0xff]],
    ["ZIP/Office", [0x50, 0x4b, 3, 4]],
    ["GIF", [0x47, 0x49, 0x46]],
  ],
  PII = [
    ["email", /[\w.+-]+@[\w-]+\.[\w.-]+/g],
    ["phone (KE)", /(?:\+?254|0)[17]\d{8}/g],
    ["national-ID-like", /\b\d{8}\b/g],
  ];
export default svc({
  id: "EVL-005",
  lab: "EVLAB",
  title: "Evidence registration: hashing, type sniffing, PII scan, duplicate check",
  summary:
    "Registers an evidence file: SHA-256, size, true file type from magic bytes (not extension), PII/redaction scan, and cross-learner duplicate detection (match count only; never reveals who).",
  stateful: true,
  fields: [
    f("action", "text", "register", "register | list"),
    f("name", "text", "ping-test.txt"),
    f(
      "text",
      "area",
      "Reply from 10.0.0.2: bytes=32 time=1ms TTL=64\nContact supervisor: j.doe@example.com 0712345678",
    ),
    f("base64", "text", "", "optional binary content"),
    f("classification", "text", "workplace-log"),
  ],
  run(i, ctx) {
    const reg = `svc:EVL-005:list`;
    const L = ctx.ws.get(reg) || [];
    if (i.action === "list") return { evidence: L };
    need(i.action === "register", "action must be register or list");
    need(/^[\w .()-]{1,120}$/.test(i.name), "file name has invalid characters");
    const buf = i.base64 ? Buffer.from(i.base64, "base64") : Buffer.from(i.text, "utf8");
    need(buf.length > 0 && buf.length <= 5e6, "content must be 1 byte-5 MB");
    const h = sha(buf.toString("latin1") + "|" + buf.length),
      real = require_hash(buf),
      type =
        MAGIC.find(([, m]) => m.every((b, k) => buf[k] === b))?.[0] ||
        (/^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/.test(buf.toString("utf8"))
          ? "text"
          : "unknown binary"),
      ext = (i.name.split(".").pop() || "").toLowerCase(),
      mismatch =
        (type === "PDF" && ext !== "pdf") ||
        (type === "PNG" && ext !== "png") ||
        (type === "JPEG" && !["jpg", "jpeg"].includes(ext)) ||
        (type === "text" && ["pdf", "png", "jpg", "jpeg", "zip", "docx"].includes(ext));
    const pii =
      type === "text"
        ? PII.flatMap(([k, re]) =>
            [...buf.toString("utf8").matchAll(re)].map((m) => ({
              kind: k,
              preview: m[0].slice(0, 3) + "***",
              position: m.index,
            })),
          )
        : [];
    const idx = ctx.shared.get("hash-index") || {};
    const owners = idx[real] || [];
    const others = owners.filter((o) => o !== ctx.user.id).length,
      mine = owners.includes(ctx.user.id);
    if (!mine) {
      idx[real] = [...owners, ctx.user.id];
      ctx.shared.put("hash-index", idx);
    }
    const rec = {
      name: i.name,
      sha256: real,
      bytes: buf.length,
      detectedType: type,
      classification: i.classification,
      registeredAt: ctx.now().toISOString(),
    };
    L.push(rec);
    ctx.ws.put(reg, L);
    ctx.audit("evidence.register", i.name, { sha: real.slice(0, 12), bytes: buf.length });
    return {
      ...rec,
      extensionMismatch: mismatch ? `File content is ${type} but name ends .${ext}` : null,
      piiFindings: pii,
      redactionRequired: pii.length > 0,
      duplicateOfOtherLearner:
        others > 0
          ? `Identical content already submitted by ${others} other learner(s): trainer will review for originality`
          : null,
      resubmittedByYou: mine,
      tamperEvidence: "Hash recorded now; any later change to the file changes the hash.",
    };
  },
});
import { createHash } from "node:crypto";
function require_hash(buf) {
  return createHash("sha256").update(buf).digest("hex");
}
