// A42 ACC001 — keyboard-accessible navigation. Audits the React source for click handlers that a keyboard cannot reach and for positive tab order, and checks the navigation shell: a skip link to the main content, labelled nav landmarks and dialogs that close with Escape.
import {
  sourceAudit,
  sourceFile,
  sourceAvailable,
  mustViewA11y,
  type Actor,
  type SourceOpts,
} from "./a42-kit.js";
export function navigationChecks() {
  if (!sourceAvailable())
    return { available: false, checks: [] as { check: string; ok: boolean; where: string }[] };
  const chrome = [
    sourceFile("components/PlatformChrome.tsx"),
    sourceFile("components/portal/PortalShell.tsx"),
    sourceFile("components/Nav.tsx"),
  ]
    .filter(Boolean)
    .join("\n");
  const dialogs = sourceFile("lib/useDialogKeys.ts") ?? "";
  return {
    available: true,
    checks: [
      {
        check: "Skip link to #main-content",
        ok: /skip/i.test(chrome) && /#main-content/.test(chrome),
        where: "PlatformChrome / PortalShell",
      },
      {
        check: "Main landmark with id main-content",
        ok: /id=["']main-content["']/.test(chrome),
        where: "PlatformChrome / PortalShell",
      },
      {
        check: "Navigation landmarks are labelled",
        ok: /<nav[^>]*aria-label/.test(chrome),
        where: "Nav / PortalShell",
      },
      {
        check: "Dialogs handle the Escape key",
        ok: /Escape/.test(dialogs),
        where: "lib/useDialogKeys.ts",
      },
      {
        check: "Current page is announced (aria-current)",
        ok: /aria-current/.test(chrome),
        where: "Nav / PortalShell",
      },
    ],
  };
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  return { ...sourceAudit("keyboard", o), navigation: navigationChecks() };
}
