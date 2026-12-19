// A38 LMS034 — accessible interface and keyboard navigation. People store text size, high contrast, reduced motion and underlined links; the frontend (lib/a11y.ts) applies them as classes on the
// page root, adds a skip-to-content link, a visible focus ring and keyboard shortcuts. This service validates and stores the choices. Needs a real browser and screen reader to verify: black.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
export const DEFAULTS = {
  fontScale: 1,
  highContrast: false,
  reducedMotion: false,
  underlineLinks: false,
};
export async function mine(userId: string) {
  const r = await prisma.accessibilityPreference.findUnique({ where: { userId } });
  return r
    ? {
        fontScale: r.fontScale,
        highContrast: r.highContrast,
        reducedMotion: r.reducedMotion,
        underlineLinks: r.underlineLinks,
      }
    : DEFAULTS;
}
export async function save(userId: string, p: Partial<typeof DEFAULTS>) {
  const next = { ...(await mine(userId)), ...p };
  if (typeof next.fontScale !== "number" || next.fontScale < 0.8 || next.fontScale > 2)
    return fail(400, "Text size is between 80% and 200%.");
  next.fontScale = Math.round(next.fontScale * 20) / 20;
  await prisma.accessibilityPreference.upsert({
    where: { userId },
    create: { userId, ...next },
    update: { ...next, updatedAt: new Date() },
  });
  return next;
}
export const reset = async (userId: string) => {
  await prisma.accessibilityPreference.deleteMany({ where: { userId } });
  return DEFAULTS;
};
export const SHORTCUTS = [
  { keys: "Alt+S", does: "Skip to main content" },
  { keys: "Alt+M", does: "Open the main menu" },
  { keys: "Alt+/", does: "Focus the search box" },
  { keys: "Esc", does: "Close a dialog or menu" },
  { keys: "?", does: "Show the keyboard shortcut list" },
];
