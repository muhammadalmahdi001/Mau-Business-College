import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-013",
  lab: "CYBLAB",
  title: "Encryption & key-management workshop (AES-256-GCM)",
  summary:
    "Really encrypts/decrypts synthetic text with PBKDF2-derived AES-256-GCM, demonstrates authenticated-encryption tamper detection, wrong-key failure and key-derivation cost.",
  fields: [
    f("action", "text", "encrypt", "encrypt | decrypt | tamper-test"),
    f("plaintext", "text", "Synthetic exam paper: Q1 ..."),
    f("passphrase", "text", "training-passphrase-1"),
    f("package", "json", null),
    f("iterations", "number", 120000),
  ],
  run(i) {
    need(i.iterations >= 10000 && i.iterations <= 1000000, "iterations 10k-1M");
    need(String(i.passphrase).length >= 8, "passphrase must be >= 8 characters");
    const enc = (pt, pw, it) => {
      const salt = crypto.randomBytes(16),
        iv = crypto.randomBytes(12),
        t0 = process.hrtime.bigint(),
        key = crypto.pbkdf2Sync(pw, salt, it, 32, "sha256"),
        kdfMs = Number(process.hrtime.bigint() - t0) / 1e6,
        c = crypto.createCipheriv("aes-256-gcm", key, iv),
        ct = Buffer.concat([c.update(pt, "utf8"), c.final()]);
      return {
        pkg: {
          v: 1,
          kdf: "PBKDF2-SHA256",
          iter: it,
          salt: salt.toString("base64"),
          iv: iv.toString("base64"),
          tag: c.getAuthTag().toString("base64"),
          ct: ct.toString("base64"),
        },
        kdfMs,
      };
    };
    const dec = (p, pw) => {
      try {
        const key = crypto.pbkdf2Sync(pw, Buffer.from(p.salt, "base64"), p.iter, 32, "sha256"),
          d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(p.iv, "base64"));
        d.setAuthTag(Buffer.from(p.tag, "base64"));
        return {
          ok: true,
          plaintext: Buffer.concat([d.update(Buffer.from(p.ct, "base64")), d.final()]).toString(
            "utf8",
          ),
        };
      } catch (e) {
        return {
          ok: false,
          error: "Authentication failed: wrong key or data modified (GCM tag mismatch)",
        };
      }
    };
    if (i.action === "encrypt") {
      const { pkg, kdfMs } = enc(i.plaintext, i.passphrase, i.iterations);
      return {
        package: pkg,
        kdfMs: round(kdfMs, 1),
        keyManagement: [
          "Never store the passphrase with the ciphertext",
          "Salt is random per message (stops precomputed tables)",
          "IV must never repeat under one key (random 96-bit used)",
          "Rotate keys and re-encrypt on suspected exposure",
        ],
      };
    }
    if (i.action === "decrypt") {
      need(i.package && i.package.ct, "package required for decrypt");
      return dec(i.package, i.passphrase);
    }
    if (i.action === "tamper-test") {
      const { pkg } = enc(i.plaintext, i.passphrase, i.iterations),
        ct = Buffer.from(pkg.ct, "base64");
      ct[0] ^= 1;
      return {
        untouched: dec(pkg, i.passphrase).ok,
        flippedOneBit: dec({ ...pkg, ct: ct.toString("base64") }, i.passphrase),
        wrongPassphrase: dec(pkg, i.passphrase + "x"),
        lesson: "GCM provides integrity as well as confidentiality: any change is detected.",
      };
    }
    throw new VErr("action must be encrypt, decrypt or tamper-test");
  },
});
