// A40 UX011 — accessible status indicators. Every status is served as label + icon + tone + plain meaning, so the badge never relies on colour alone; `audit` fails if an entry loses its icon, label or meaning, and `coverage` checks the shared StatusBadge component renders both text and icon.
import { STATUS_VOCAB, statusInfo, statusProblems } from "./a40-ux-rules.js";
import { available, read } from "./ui-source-kit.js";
export const vocabulary = () =>
  Object.entries(STATUS_VOCAB).map(([status, v]) => ({ status, ...v }));
export const describe = (status: string) => ({ status, ...statusInfo(status) });
export function audit() {
  const problems = statusProblems();
  let component: string | null = null;
  if (available()) {
    const s = read("components/portal/StatusBadge.tsx");
    component = !s
      ? "StatusBadge.tsx is missing."
      : !/aria-hidden/.test(s) || !/\.label/.test(s)
        ? "StatusBadge must show the label as text and hide the icon from screen readers."
        : null;
    if (component) problems.push(component);
  }
  return { ok: problems.length === 0, problems, count: Object.keys(STATUS_VOCAB).length };
}
