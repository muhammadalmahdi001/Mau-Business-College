import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

/** AES-256-GCM helpers, TOTP (RFC 6238) and password hashing shared by SEC-012/016/022/023 and the standalone identity layer. */

export const KEY_BYTES = 32;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;

export function randomKey(): Uint8Array {
  return new Uint8Array(randomBytes(KEY_BYTES));
}

/** Authenticated encryption of a small value (used to wrap data keys and encrypt secrets). Output = iv | tag | ciphertext. */
export function sealBytes(key: Uint8Array, plain: Uint8Array, aad?: Uint8Array): Uint8Array {
  if (key.length !== KEY_BYTES) throw new Error("key must be 32 bytes");
  const iv = randomBytes(IV_BYTES);
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(aad);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return new Uint8Array(Buffer.concat([iv, c.getAuthTag(), ct]));
}

export function openBytes(key: Uint8Array, sealed: Uint8Array, aad?: Uint8Array): Uint8Array {
  if (key.length !== KEY_BYTES) throw new Error("key must be 32 bytes");
  if (sealed.length < IV_BYTES + TAG_BYTES) throw new Error("sealed value too short");
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const d = createDecipheriv("aes-256-gcm", key, iv);
  if (aad) d.setAAD(aad);
  d.setAuthTag(tag);
  return new Uint8Array(
    Buffer.concat([d.update(sealed.subarray(IV_BYTES + TAG_BYTES)), d.final()]),
  );
}

/** Derives a purpose-specific 32-byte key from a master secret (HKDF-SHA256) so one secret never serves two purposes. */
export function deriveKey(
  master: string | Uint8Array,
  purpose: string,
  salt = "poe-v1",
): Uint8Array {
  return new Uint8Array(
    hkdfSync(
      "sha256",
      typeof master === "string" ? Buffer.from(master) : master,
      Buffer.from(salt),
      Buffer.from(purpose),
      KEY_BYTES,
    ),
  );
}

export function hex(b: Uint8Array): string {
  return Buffer.from(b).toString("hex");
}
export function fromHex(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "hex"));
}
export function b64url(b: Uint8Array | string): string {
  return Buffer.from(b as any).toString("base64url");
}
export function fromB64url(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64url"));
}
export function ctEqual(a: Uint8Array | string, b: Uint8Array | string): boolean {
  const x = Buffer.from(a as any);
  const y = Buffer.from(b as any);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ---------- passwords (scrypt, per-user salt, self-describing parameters so they can be raised later) ---------- */
export function hashPassword(password: string, params = { N: 16384, r: 8, p: 1 }): string {
  const salt = randomBytes(16);
  const dk = scryptSync(password.normalize("NFKC"), salt, 32, {
    N: params.N,
    r: params.r,
    p: params.p,
  });
  return `scrypt$${params.N}$${params.r}$${params.p}$${salt.toString("base64url")}$${dk.toString("base64url")}`;
}
export function verifyPassword(
  password: string,
  stored: string,
): { ok: boolean; needsRehash: boolean } {
  const [alg, N, r, p, salt, dk] = stored.split("$");
  if (alg !== "scrypt" || !salt || !dk) return { ok: false, needsRehash: false };
  const got = scryptSync(password.normalize("NFKC"), Buffer.from(salt, "base64url"), 32, {
    N: +N,
    r: +r,
    p: +p,
  });
  return { ok: ctEqual(got, Buffer.from(dk, "base64url")), needsRehash: +N < 16384 };
}

/* ---------- base32 (RFC 4648, no padding) and TOTP/HOTP (RFC 4226 / 6238) ---------- */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(b: Uint8Array): string {
  let bits = 0,
    val = 0,
    out = "";
  for (const byte of b) {
    val = (val << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Uint8Array {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0,
    val = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("invalid base32 character");
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}
export function hotp(
  secret: Uint8Array,
  counter: number,
  digits = 6,
  algo: "sha1" | "sha256" | "sha512" = "sha1",
): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac(algo, secret).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}
export function totp(
  secret: Uint8Array,
  atMs: number,
  stepSec = 30,
  digits = 6,
  algo: "sha1" | "sha256" | "sha512" = "sha1",
): string {
  return hotp(secret, Math.floor(atMs / 1000 / stepSec), digits, algo);
}

/** Random recovery codes in groups (e.g. ABCD-EFGH) from an unambiguous alphabet. */
export function recoveryCodes(n: number): string[] {
  const alpha = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: n }, () => {
    const b = randomBytes(8);
    let s = "";
    for (let i = 0; i < 8; i++) s += alpha[b[i] % alpha.length];
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
