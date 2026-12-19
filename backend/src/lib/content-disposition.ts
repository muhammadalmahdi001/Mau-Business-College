// A11 TRN008 — Content-Disposition for uploaded files.
// sanitizeFilename keeps any Unicode (an en dash, Chinese, accents). Node refuses header values holding characters
// above U+00FF, so serving "Lesson 1 – Intro.pdf" threw inside sendFile and the file could not be opened. Send an
// ASCII fallback plus the RFC 6266 / 5987 `filename*` form, which every current browser prefers.

export type Disposition = "inline" | "attachment";

const asciiFallback = (name: string): string => {
  const cleaned = name
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\%;]/g, "_")
    .trim();
  return cleaned || "download";
};

const rfc5987 = (name: string): string =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function contentDisposition(kind: Disposition, name: string): string {
  const safe = name.replace(/[\u0000-\u001f\u007f]/g, "").trim() || "download";
  const fallback = asciiFallback(safe);
  return fallback === safe
    ? `${kind}; filename="${fallback}"`
    : `${kind}; filename="${fallback}"; filename*=UTF-8''${rfc5987(safe)}`;
}
