import { inflateRawSync } from "node:zlib";
import { crc32 } from "./zip";
import { sha256Hex } from "./hash";

export interface ZipFileEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
  offset: number;
}
export interface ZipRead {
  name: string;
  data: Uint8Array;
  crcOk: boolean;
  sha256: string;
}

/**
 * Reads a ZIP by its CENTRAL DIRECTORY (so entries written by a streaming writer, whose local headers may not carry sizes, still read correctly),
 * supports STORE and DEFLATE, and checks every entry's CRC-32. Used to prove that an exported package can really be opened and that
 * its manifest hashes match the bytes inside (POE-TST-014, POE-OPS-021). Refuses archives that claim absurd sizes (zip bombs).
 */
export function listZip(bytes: Uint8Array): ZipFileEntry[] {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--)
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error("not a ZIP archive: no end-of-central-directory record");
  const count = b.readUInt16LE(eocd + 10);
  const cdSize = b.readUInt32LE(eocd + 12);
  const cdOff = b.readUInt32LE(eocd + 16);
  if (cdOff + cdSize > b.length) throw new Error("central directory points outside the file");
  const out: ZipFileEntry[] = [];
  let p = cdOff;
  for (let n = 0; n < count; n++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error(`bad central directory entry ${n}`);
    const method = b.readUInt16LE(p + 10);
    const crc = b.readUInt32LE(p + 16);
    const csize = b.readUInt32LE(p + 20);
    const size = b.readUInt32LE(p + 24);
    const nl = b.readUInt16LE(p + 28),
      xl = b.readUInt16LE(p + 30),
      cl = b.readUInt16LE(p + 32);
    const offset = b.readUInt32LE(p + 42);
    out.push({
      name: b.subarray(p + 46, p + 46 + nl).toString("utf8"),
      method,
      compressedSize: csize,
      size,
      crc,
      offset,
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
export function readZip(bytes: Uint8Array, opts: { maxTotalBytes?: number } = {}): ZipRead[] {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = listZip(bytes);
  const max = opts.maxTotalBytes ?? 2 * 1024 ** 3;
  let total = 0;
  const out: ZipRead[] = [];
  for (const e of entries) {
    total += e.size;
    if (total > max) throw new Error("archive expands beyond the allowed size");
    if (b.readUInt32LE(e.offset) !== 0x04034b50) throw new Error(`bad local header for ${e.name}`);
    const nl = b.readUInt16LE(e.offset + 26),
      xl = b.readUInt16LE(e.offset + 28);
    const start = e.offset + 30 + nl + xl;
    const raw = b.subarray(start, start + e.compressedSize);
    if (e.method !== 0 && e.method !== 8)
      throw new Error(`${e.name}: unsupported compression method ${e.method}`);
    const data = e.method === 8 ? new Uint8Array(inflateRawSync(raw)) : new Uint8Array(raw);
    out.push({
      name: e.name,
      data,
      crcOk: data.length === e.size && crc32(data) === e.crc,
      sha256: sha256Hex(data),
    });
  }
  return out;
}
