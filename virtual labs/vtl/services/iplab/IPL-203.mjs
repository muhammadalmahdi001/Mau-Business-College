import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { crc32, hex2bytes, bytes2hex } from "../../core/lib/crc.mjs";
const mac = (s) => {
  const b = hex2bytes(String(s).replace(/[:-]/g, ""));
  need(b.length === 6, `bad MAC ${s}`);
  return b;
};
export default svc({
  id: "IPL-203",
  lab: "IPLAB",
  title: "Ethernet frame builder: 802.1Q tag, padding, CRC-32 FCS & corruption detection",
  summary:
    "Builds an Ethernet II frame byte-for-byte (destination, source, optional 802.1Q tag with PCP/DEI/VID, EtherType, payload padded to the 46-byte minimum), appends the CRC-32 frame check sequence, then flips a chosen bit to show that the receiver detects the corruption.",
  fields: [
    f("dst", "text", "ff:ff:ff:ff:ff:ff"),
    f("src", "text", "00:25:96:12:34:56"),
    f("vlanId", "number", 20, "VID (0 = untagged)"),
    f("pcp", "number", 5),
    f("etherType", "text", "0800"),
    f("payloadText", "text", "HELLO VTL"),
    f("flipBit", "number", 100, "bit index to corrupt (-1 = none)"),
  ],
  run(i) {
    need(i.vlanId >= 0 && i.vlanId <= 4094 && i.pcp >= 0 && i.pcp <= 7, "VID 0-4094, PCP 0-7");
    const et = hex2bytes(i.etherType);
    need(et.length === 2, "etherType is 2 bytes of hex");
    let pay = Buffer.from(i.payloadText, "utf8");
    need(pay.length <= 1500, "payload > 1500 bytes needs jumbo frames");
    const parts = [mac(i.dst), mac(i.src)];
    if (i.vlanId) {
      const tci = (i.pcp << 13) | i.vlanId;
      parts.push(Uint8Array.of(0x81, 0x00, tci >> 8, tci & 255));
    }
    const minPay = 60 - (i.vlanId ? 18 : 14),
      padded = pay.length < minPay ? Buffer.concat([pay, Buffer.alloc(minPay - pay.length)]) : pay;
    parts.push(et, padded);
    const body = Buffer.concat(parts.map((p) => Buffer.from(p))),
      fcs = crc32(body),
      fcsBytes = Buffer.alloc(4);
    fcsBytes.writeUInt32LE(fcs);
    const frame = Buffer.concat([body, fcsBytes]);
    const verify = (b) => {
      const x = b.subarray(0, -4),
        got = b.readUInt32LE(b.length - 4);
      return crc32(x) === got;
    };
    const out = {
      frameHex: bytes2hex(frame),
      frameBytes: frame.length,
      headerBytes: i.vlanId ? 18 : 14,
      padBytes: padded.length - pay.length,
      fcsHex: fcs.toString(16).padStart(8, "0"),
      fcsStoredOnWire: bytes2hex(fcsBytes),
      fcsValid: verify(frame),
      minimumFrameOk: frame.length >= 64,
      vlanTag: i.vlanId
        ? {
            tpid: "0x8100",
            pcp: i.pcp,
            vid: i.vlanId,
            tciHex: (((i.pcp << 13) | i.vlanId) >>> 0).toString(16).padStart(4, "0"),
          }
        : null,
      crc32Of_123456789: crc32(Buffer.from("123456789")).toString(16),
    };
    if (i.flipBit >= 0) {
      need(i.flipBit < frame.length * 8, `flipBit must be < ${frame.length * 8}`);
      const bad = Buffer.from(frame);
      bad[i.flipBit >> 3] ^= 1 << (i.flipBit & 7);
      out.corruption = {
        bit: i.flipBit,
        byteIndex: i.flipBit >> 3,
        receiverAccepts: verify(bad),
        explanation:
          "CRC-32 detects every single-bit error and all bursts up to 32 bits; a failed FCS makes the NIC drop the frame silently.",
      };
    }
    return out;
  },
});
