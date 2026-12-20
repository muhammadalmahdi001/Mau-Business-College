import { defineService } from "../../core/service";
export default defineService<
  { mime: string; altText?: string; transcript?: string; caption?: string },
  { ok: boolean; problems: string[] }
>(
  {
    code: "POE-EVID-036",
    name: "Support accessible descriptions for images and media",
    roles: "any",
    covers: ["POE-EVID-035", "POE-ACC-004", "POE-ACC-005"],
  },
  ({ mime, altText, transcript, caption }) => {
    const p: string[] = [];
    const a = (altText ?? "").trim();
    if (mime.startsWith("image/")) {
      if (a.length < 10) p.push("image needs alt text of at least 10 characters");
      if (/^(image|photo|picture|img_?\d*)(\.\w+)?$/i.test(a))
        p.push("alt text is a filename-style placeholder");
    }
    if (mime.startsWith("video/") && !(caption || transcript))
      p.push("video needs captions or a transcript");
    if (mime.startsWith("audio/") && !transcript?.trim()) p.push("audio needs a transcript");
    return { ok: !p.length, problems: p };
  },
);
