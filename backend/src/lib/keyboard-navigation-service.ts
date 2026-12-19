// A40 UX014 — keyboard navigation. Serves the keyboard map shown in the help drawer and runs the focus-trap audit: every dialog in the React source needs aria-modal, an accessible name, Esc to close and focus moved inside. The audit reads the real files. Black: tab order itself needs a browser and a keyboard.
import { KEYMAP, dialogProblems } from "./a40-ux-rules.js";
import { available, read, walk } from "./ui-source-kit.js";
export const keymap = () => KEYMAP;
export function focusTrapAudit() {
  if (!available()) return { available: false as const, dialogs: 0, problems: [] as string[] };
  let dialogs = 0;
  const problems: string[] = [];
  for (const f of walk("", [".tsx"])) {
    const s = read(f);
    if (!s || !/role=["']dialog["']/.test(s)) continue;
    dialogs++;
    problems.push(...dialogProblems(f, s));
  }
  return { available: true as const, dialogs, problems };
}
