// A40 UX024 — consistent terminology. Scans visible UI strings for words the college has ruled out ("Log in" → "Sign in", "Lecturer" → "Trainer", "E-mail" → "Email") and reports file, line and the preferred wording; the same scan runs as a test over the whole React source so the inconsistency cannot come back. Complements A38 LMS038 (configurable term labels).
import { TERM_PAIRS, termViolations } from "./a40-ux-rules.js";
import { available, read, walk } from "./ui-source-kit.js";
export const rules = () =>
  TERM_PAIRS.map((p) => ({ avoid: p.avoid.source, prefer: p.prefer, why: p.why }));
export const scanText = (file: string, text: string) => termViolations(file, text);
export function scanSource() {
  if (!available())
    return {
      available: false as const,
      files: 0,
      violations: [] as ReturnType<typeof termViolations>,
    };
  const files = walk("", [".tsx"]);
  return {
    available: true as const,
    files: files.length,
    violations: files.flatMap((f) => termViolations(f, read(f) ?? "")),
  };
}
