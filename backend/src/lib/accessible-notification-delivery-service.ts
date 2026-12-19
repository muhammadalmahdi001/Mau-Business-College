// A42 ACC029 — accessible notifications. Shapes any notification for the person's profile (plain words, severity named in text not colour alone, no emoji-only meaning, a polite or assertive live-region hint) and audits the notification surfaces for aria-live.
import { prisma } from "./prisma.js";
import { sourceAudit, mustViewA11y, type Actor, type SourceOpts } from "./a42-kit.js";
export type Severity = "info" | "success" | "warning" | "error";
const WORD: Record<Severity, string> = {
  info: "Information",
  success: "Success",
  warning: "Warning",
  error: "Problem",
};
export function shape(
  n: { title: string; body: string; severity?: Severity },
  p: { simplifiedUI?: boolean; screenReader?: boolean } = {},
) {
  const sev = n.severity ?? "info";
  const strip = (s: string) =>
    s
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  const title = strip(n.title),
    body = strip(n.body);
  return {
    text: `${WORD[sev]}: ${title}. ${body}`,
    title,
    body,
    severityLabel: WORD[sev],
    ariaLive: sev === "error" || sev === "warning" ? "assertive" : "polite",
    role: sev === "error" ? "alert" : "status",
    plainLanguage: !!p.simplifiedUI,
    dismissible: true,
    autoDismissMs:
      p.screenReader || p.simplifiedUI ? null : sev === "success" || sev === "info" ? 8000 : null,
  };
}
export async function forUser(
  actor: Actor,
  n: { title: string; body: string; severity?: Severity },
) {
  const [prof, prefs] = await Promise.all([
    prisma.accessibilityProfile.findUnique({
      where: { userId: actor.id },
      select: { simplifiedUI: true },
    }),
    prisma.userAccessibilityPreferences.findUnique({
      where: { userId: actor.id },
      select: { screenReaderOptimized: true },
    }),
  ]);
  return shape(n, { simplifiedUI: prof?.simplifiedUI, screenReader: prefs?.screenReaderOptimized });
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  return sourceAudit("notifications", o);
}
