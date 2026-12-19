// PRD-SEC-01 / INT-128: encryption at rest for secrets held in the integration store (subscriber secrets and registered VBL
// webhook secrets). AES-256-GCM with a random 96-bit IV per value; the key is derived from MAU_SECRETS_KEY with SHA-256.
// Sealed values are self-describing ("enc:v1:<base64 iv|tag|ciphertext>"), so a store can hold a mix of plaintext (written
// before a key existed) and sealed values and still be read; `rotate()` re-seals everything under a new key.
// No key configured -> values pass through unchanged (development default). Production launch requires a key.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";
export class SecretBox {
  constructor(keyMaterial) {
    this.key = keyMaterial ? createHash("sha256").update(String(keyMaterial)).digest() : null;
  }
  get enabled() {
    return !!this.key;
  }
  static isSealed(v) {
    return typeof v === "string" && v.startsWith(PREFIX);
  }
  seal(plain) {
    if (!this.key || SecretBox.isSealed(plain)) return plain;
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", this.key, iv),
      ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
    return PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
  }
  open(value) {
    if (!SecretBox.isSealed(value)) return value;
    if (!this.key) throw new Error("a sealed secret was found but MAU_SECRETS_KEY is not set");
    const raw = Buffer.from(value.slice(PREFIX.length), "base64");
    if (raw.length < 29) throw new Error("sealed secret is truncated");
    const d = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    try {
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
    } catch {
      throw new Error("sealed secret cannot be opened with this key (wrong key or tampered value)");
    }
  }
}

// Every (table, key column, secret column) the gateway keeps a secret in.
export const SECRET_COLUMNS = [
  ["subscriptions", "name", "secret"],
  ["webhook_secrets", "institution_id", "secret"],
];

// Re-seal every stored secret under `to`, reading with `from` (either may be a disabled box: that means plaintext).
// Runs as one transaction: either every secret moves to the new key or none does.
export function rotate(store, from, to) {
  let n = 0;
  store.tx(() => {
    for (const [table, keyCol, col] of SECRET_COLUMNS)
      for (const r of store.all(`SELECT ${keyCol} AS k, ${col} AS v FROM ${table}`)) {
        const plain = from.open(r.v),
          next = to.seal(plain);
        if (next !== r.v) {
          store.run(`UPDATE ${table} SET ${col}=? WHERE ${keyCol}=?`, next, r.k);
          n++;
        }
      }
  });
  return { rotated: n, sealed: to.enabled };
}

// Counts of plaintext vs sealed values: what an inspector (or a test) checks to prove nothing is stored in the clear.
export function inspect(store) {
  const out = {};
  for (const [table, , col] of SECRET_COLUMNS) {
    const rows = store.all(`SELECT ${col} AS v FROM ${table}`);
    out[table] = {
      total: rows.length,
      sealed: rows.filter((r) => SecretBox.isSealed(r.v)).length,
      plaintext: rows.filter((r) => !SecretBox.isSealed(r.v)).length,
    };
  }
  return out;
}
