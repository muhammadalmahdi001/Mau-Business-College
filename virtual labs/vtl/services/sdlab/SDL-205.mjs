import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "SDL-205",
  lab: "SDLAB",
  title:
    "Text encoding inspector: code points, UTF-8/UTF-16 bytes, Base64, percent-encoding & mojibake",
  summary:
    "Breaks text into Unicode code points with their UTF-8 and UTF-16 encodings, produces Base64, Base64url, hex and percent-encoded forms with round-trip proof, shows what happens when UTF-8 bytes are wrongly read as Latin-1 (mojibake) and checks for a byte-order mark and overlong or invalid sequences.",
  fields: [
    f("text", "text", "Café Nairobi ✓ 😀"),
    f("hexToDecode", "text", "c3 28 e2 82 ac f0 9f 98 80"),
  ],
  run(i) {
    need(i.text.length > 0 && i.text.length <= 5000, "text 1-5000 characters");
    const cps = [...i.text],
      buf = Buffer.from(i.text, "utf8");
    const rows = cps.slice(0, 60).map((c) => {
      const cp = c.codePointAt(0),
        u8 = [...Buffer.from(c, "utf8")],
        u16 = [];
      for (let k = 0; k < c.length; k++) u16.push(c.charCodeAt(k).toString(16).padStart(4, "0"));
      return {
        char: c,
        codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`,
        utf8Bytes: u8.map((b) => b.toString(16).padStart(2, "0")).join(" "),
        utf8Length: u8.length,
        utf16Units: u16.join(" "),
        surrogatePair: c.length === 2,
      };
    });
    const moji = buf.toString("latin1"),
      dec = Buffer.from(i.hexToDecode.replace(/\s+/g, ""), "hex");
    const bad = [];
    for (let k = 0; k < dec.length; ) {
      const b = dec[k],
        n =
          b < 0x80
            ? 1
            : b >= 0xc2 && b < 0xe0
              ? 2
              : b >= 0xe0 && b < 0xf0
                ? 3
                : b >= 0xf0 && b < 0xf5
                  ? 4
                  : 0;
      if (!n) {
        bad.push({
          at: k,
          byte: b.toString(16),
          problem:
            b >= 0x80 && b < 0xc2
              ? "stray continuation byte or overlong lead (C0/C1)"
              : "invalid lead byte",
        });
        k++;
        continue;
      }
      let ok = k + n <= dec.length;
      for (let j = 1; ok && j < n; j++) ok = (dec[k + j] & 0xc0) === 0x80;
      if (!ok) {
        bad.push({ at: k, byte: b.toString(16), problem: "truncated or malformed sequence" });
        k++;
      } else k += n;
    }
    return {
      codePoints: cps.length,
      utf16CodeUnits: i.text.length,
      utf8Bytes: buf.length,
      bytesPerChar: +(buf.length / cps.length).toFixed(2),
      table: rows,
      hex: buf.toString("hex"),
      base64: buf.toString("base64"),
      base64url: buf.toString("base64url"),
      percentEncoded: encodeURIComponent(i.text),
      base64RoundTrip: Buffer.from(buf.toString("base64"), "base64").toString("utf8") === i.text,
      mojibakeIfReadAsLatin1: moji,
      mojibakeVisible: moji !== i.text,
      startsWithBOM: buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      decodeCheck: {
        input: i.hexToDecode,
        valid: !bad.length,
        errors: bad,
        lenientDecode: dec.toString("utf8"),
      },
      lesson:
        "Never measure text by length: characters, UTF-16 units and UTF-8 bytes differ. Always declare the encoding (UTF-8) at every boundary.",
    };
  },
});
