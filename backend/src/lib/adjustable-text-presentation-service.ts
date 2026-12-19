// A42 ACC012 — adjustable text presentation: letter, word and paragraph spacing, line height, line length, font and alignment, within the WCAG 1.4.12 range, saved per user and applied as CSS variables on every page.
import { prisma } from "./prisma.js";
import {
  TEXT_DEFAULTS,
  cssVars,
  meetsWcag1412,
  textProblem,
  type TextPresentation,
} from "./a42-acc-rules.js";
import { fail, audit, type Actor } from "./a42-kit.js";
const view = (r: Partial<TextPresentation> | null) => {
  const v = { ...TEXT_DEFAULTS, ...(r ?? {}) } as TextPresentation;
  return {
    settings: v,
    cssVars: cssVars(v),
    customised: JSON.stringify(v) !== JSON.stringify(TEXT_DEFAULTS),
    meetsWcagTextSpacing: meetsWcag1412(v),
  };
};
export async function get(actor: Actor) {
  const r = await prisma.a11yTextPresentation.findUnique({ where: { userId: actor.id } });
  return view(r);
}
export async function set(actor: Actor, i: Partial<TextPresentation>) {
  const bad = textProblem(i);
  if (bad) return fail(400, bad);
  const d = {
    ...(i.letterSpacing != null ? { letterSpacing: i.letterSpacing } : {}),
    ...(i.wordSpacing != null ? { wordSpacing: i.wordSpacing } : {}),
    ...(i.paragraphSpacing != null ? { paragraphSpacing: i.paragraphSpacing } : {}),
    ...(i.lineHeight != null ? { lineHeight: i.lineHeight } : {}),
    ...(i.maxLineChars != null ? { maxLineChars: i.maxLineChars } : {}),
    ...(i.fontFamily ? { fontFamily: i.fontFamily } : {}),
    ...(i.textAlign ? { textAlign: i.textAlign } : {}),
    updatedAt: new Date(),
  };
  const r = await prisma.a11yTextPresentation.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, ...d },
    update: d,
  });
  await audit(actor.id, "a11y.text.set", "User", actor.id, d);
  return view(r);
}
export async function reset(actor: Actor) {
  await prisma.a11yTextPresentation.deleteMany({ where: { userId: actor.id } });
  return view(null);
}
export const preset = (name: string) => {
  const p: Record<string, Partial<TextPresentation>> = {
    "wcag-spacing": {
      letterSpacing: 0.12,
      wordSpacing: 0.16,
      paragraphSpacing: 2,
      lineHeight: 1.5,
    },
    "easy-reading": {
      letterSpacing: 0.05,
      wordSpacing: 0.12,
      paragraphSpacing: 1.5,
      lineHeight: 1.8,
      maxLineChars: 70,
      fontFamily: "readable",
      textAlign: "left",
    },
    dyslexia: {
      letterSpacing: 0.08,
      wordSpacing: 0.2,
      paragraphSpacing: 2,
      lineHeight: 1.8,
      maxLineChars: 60,
      fontFamily: "dyslexia",
      textAlign: "left",
    },
  };
  return p[name] ?? fail(404, `Presets: ${Object.keys(p).join(", ")}.`);
};
