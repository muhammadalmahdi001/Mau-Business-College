// Compact, lossless encoding of numeric arrays inside JSON documents (base64 of the raw little-endian bytes),
// plus canonical JSON and content hashing used for model / dataset integrity checks.
import crypto from "node:crypto";

export function f64ToB64(arr) {
  const a = arr instanceof Float64Array ? arr : Float64Array.from(arr);
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
}

export function b64ToF64(s) {
  const buf = Buffer.from(String(s), "base64");
  const out = new Float64Array(buf.length / 8);
  new Uint8Array(out.buffer).set(buf);
  return out;
}

export function i32ToB64(arr) {
  const a = arr instanceof Int32Array ? arr : Int32Array.from(arr);
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
}

export function b64ToI32(s) {
  const buf = Buffer.from(String(s), "base64");
  const out = new Int32Array(buf.length / 4);
  new Uint8Array(out.buffer).set(buf);
  return out;
}

export function f32ToB64(arr) {
  const a = Float32Array.from(arr);
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
}

export function b64ToF32(s) {
  const buf = Buffer.from(String(s), "base64");
  const out = new Float32Array(buf.length / 4);
  new Uint8Array(out.buffer).set(buf);
  return out;
}

// The generic helpers now live in _common/codec.mjs; they are re-exported so existing AILAB imports keep working.
export { canonical, sha256, hashOf, shortId, safeStringify, safeParse } from "../_common/codec.mjs";
