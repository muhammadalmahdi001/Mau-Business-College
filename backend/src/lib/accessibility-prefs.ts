// A10 (STU039/STU041) — accessibility preference rules. The route used to trust the request body: a non-boolean flag
// went straight into Prisma (500), 0 values were silently ignored, and errors came back as { error } while every screen
// reads { message }. One validator now, shared by PUT and by the tests.
export const FONT_SIZES = [14, 16, 18, 20] as const;
export const LINE_HEIGHTS = [1.5, 1.8, 2.0] as const;
export const CONTRASTS = ["normal", "high"] as const;
export const FLAGS = [
  "dyslexiaFriendlyFont",
  "reducedMotion",
  "screenReaderOptimized",
  "lowBandwidthMode",
] as const;

export type AccessibilityPrefs = {
  fontSize: number;
  lineHeight: number;
  contrastMode: "normal" | "high";
  dyslexiaFriendlyFont: boolean;
  reducedMotion: boolean;
  screenReaderOptimized: boolean;
  lowBandwidthMode: boolean;
};
export const DEFAULT_PREFS: AccessibilityPrefs = {
  fontSize: 16,
  lineHeight: 1.5,
  contrastMode: "normal",
  dyslexiaFriendlyFont: false,
  reducedMotion: false,
  screenReaderOptimized: false,
  lowBandwidthMode: false,
};

export type PrefsResult =
  | { ok: true; data: Partial<AccessibilityPrefs> }
  | { ok: false; message: string };

/** Only known keys are read; each present key must be valid. Absent keys are left alone. */
export function validatePrefsPatch(body: unknown): PrefsResult {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return { ok: false, message: "Send your preferences as an object." };
  const b = body as Record<string, unknown>;
  const data: Partial<AccessibilityPrefs> = {};
  if (b.fontSize !== undefined) {
    if (typeof b.fontSize !== "number" || !(FONT_SIZES as readonly number[]).includes(b.fontSize))
      return { ok: false, message: `Text size must be one of ${FONT_SIZES.join(", ")} px.` };
    data.fontSize = b.fontSize;
  }
  if (b.lineHeight !== undefined) {
    if (
      typeof b.lineHeight !== "number" ||
      !(LINE_HEIGHTS as readonly number[]).includes(b.lineHeight)
    )
      return { ok: false, message: `Line spacing must be one of ${LINE_HEIGHTS.join(", ")}.` };
    data.lineHeight = b.lineHeight;
  }
  if (b.contrastMode !== undefined) {
    if (
      typeof b.contrastMode !== "string" ||
      !(CONTRASTS as readonly string[]).includes(b.contrastMode)
    )
      return { ok: false, message: "Contrast must be normal or high." };
    data.contrastMode = b.contrastMode as "normal" | "high";
  }
  for (const k of FLAGS) {
    if (b[k] === undefined) continue;
    if (typeof b[k] !== "boolean") return { ok: false, message: `${k} must be true or false.` };
    data[k] = b[k] as boolean;
  }
  return { ok: true, data };
}
