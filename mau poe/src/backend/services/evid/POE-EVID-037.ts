import { defineService } from "../../core/service";
export interface Policy {
  maxBytes: number;
  allowed: Record<string, string[]>;
} // mime -> allowed extensions
export const DEFAULT_POLICY: Policy = {
  maxBytes: 200 * 1024 * 1024,
  allowed: {
    "application/pdf": ["pdf"],
    "image/jpeg": ["jpg", "jpeg"],
    "image/png": ["png"],
    "video/mp4": ["mp4"],
    "audio/mpeg": ["mp3"],
    "text/csv": ["csv"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  },
};
export default defineService<
  { fileName: string; mime: string; sizeBytes: number; policy?: Policy },
  { ok: boolean; problems: string[] }
>(
  { code: "POE-EVID-037", name: "Validate allowed file types and sizes", roles: "any" },
  ({ fileName, mime, sizeBytes, policy = DEFAULT_POLICY }) => {
    const p: string[] = [];
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    const ok = policy.allowed[mime];
    if (!ok) p.push(`file type ${mime} is not allowed`);
    else if (!ok.includes(ext)) p.push(`extension .${ext} does not match type ${mime}`);
    if (sizeBytes <= 0) p.push("file is empty");
    if (sizeBytes > policy.maxBytes) p.push(`file exceeds ${policy.maxBytes} bytes`);
    if (/[\\/]|\.\./.test(fileName) || /\.(exe|js|bat|sh|ps1)\.[a-z]+$/i.test(fileName))
      p.push("suspicious file name");
    return { ok: !p.length, problems: p };
  },
);
