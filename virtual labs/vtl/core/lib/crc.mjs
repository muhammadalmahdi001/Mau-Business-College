// CRC-32 (IEEE 802.3, reflected, poly 0xEDB88320) used by Ethernet FCS, ZIP and PNG.
const T = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = T[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export const hex2bytes = (h) => {
  const s = String(h).replace(/[\s:]/g, "");
  if (!/^([0-9a-fA-F]{2})*$/.test(s))
    throw Object.assign(new Error("hex string must have an even number of hex digits"), {
      status: 422,
    });
  return Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
};
export const bytes2hex = (b) => Buffer.from(b).toString("hex");
