import { defineService } from "../../core/service";
import { words } from "../../core/validate";
const GENERIC = new Set([
  "document",
  "file",
  "photo",
  "image",
  "evidence",
  "work",
  "assignment",
  "picture",
  "video",
  "scan",
  "untitled",
]);
export default defineService<
  { title: string; description: string },
  { ok: boolean; problems: string[] }
>(
  { code: "POE-EVID-026", name: "Add an evidence title and description", roles: "any" },
  ({ title, description }) => {
    const p: string[] = [];
    const t = title.trim();
    if (t.length < 5 || t.length > 120) p.push("title must be 5-120 characters");
    if (GENERIC.has(t.toLowerCase())) p.push("title is too generic");
    if (/\.(pdf|jpe?g|png|docx?|xlsx?|mp4|mp3)$/i.test(t) || /^(img|dsc|scan)[_-]?\d+/i.test(t))
      p.push("title looks like a file name");
    if (words(description) < 12)
      p.push("description needs at least 12 words saying what it shows and why it is relevant");
    if (
      t &&
      description.trim().toLowerCase().startsWith(t.toLowerCase()) &&
      words(description) < 20
    )
      p.push("description only repeats the title");
    return { ok: !p.length, problems: p };
  },
);
