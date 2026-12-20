import { defineService } from "../../core/service";
const MAGIC: Array<{ mime: string; sig: number[]; offset?: number }> = [
  { mime: "application/pdf", sig: [0x25, 0x50, 0x44, 0x46] },
  { mime: "image/png", sig: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "image/jpeg", sig: [0xff, 0xd8, 0xff] },
  { mime: "application/zip", sig: [0x50, 0x4b, 0x03, 0x04] },
  { mime: "video/mp4", sig: [0x66, 0x74, 0x79, 0x70], offset: 4 },
  { mime: "audio/mpeg", sig: [0x49, 0x44, 0x33] },
];
const BLOCKED = [
  { n: "windows executable", sig: [0x4d, 0x5a] },
  { n: "ELF binary", sig: [0x7f, 0x45, 0x4c, 0x46] },
  { n: "shell script", sig: [0x23, 0x21] },
];
const OOXML = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
/** Content sniffing on the first bytes; declared MIME must agree. Malware scanning (POE-SEC-015) is a host-provided service: NOT implemented here. */
export default defineService<
  { head: number[]; declaredMime: string },
  { ok: boolean; detectedMime?: string; problems: string[] }
>(
  { code: "POE-SEC-014", name: "Validate uploads and reject disallowed file types", roles: "any" },
  ({ head, declaredMime }) => {
    const at = (sig: number[], o = 0) => sig.every((b, i) => head[o + i] === b);
    const bad = BLOCKED.find((b) => at(b.sig));
    if (bad) return { ok: false, problems: [`${bad.n} content is not allowed`] };
    const m = MAGIC.find((x) => at(x.sig, x.offset ?? 0));
    if (!m)
      return {
        ok: declaredMime === "text/csv" || declaredMime === "text/plain",
        detectedMime: undefined,
        problems: declaredMime.startsWith("text/") ? [] : ["could not identify file content"],
      };
    const match =
      m.mime === declaredMime || (m.mime === "application/zip" && OOXML.includes(declaredMime));
    return {
      ok: match,
      detectedMime: m.mime,
      problems: match ? [] : [`declared ${declaredMime} but content looks like ${m.mime}`],
    };
  },
);
