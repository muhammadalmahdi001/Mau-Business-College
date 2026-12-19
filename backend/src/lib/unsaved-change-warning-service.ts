// A40 UX009 — unsaved-change warnings. The registry names the forms that must warn before leaving with unsaved edits (the six longest); `coverage` reads the React source and says which of them really use the `useUnsavedChanges` hook, so the guarantee is checked, not assumed. Black: the browser prompt itself needs a browser.
import { GUARDED_FORMS, hasMarker } from "./a40-ux-rules.js";
import { available, read } from "./ui-source-kit.js";
export const registry = () => GUARDED_FORMS;
export function coverage() {
  if (!available())
    return {
      available: false as const,
      forms: [] as { form: string; guarded: boolean }[],
      missing: [] as string[],
    };
  const forms = GUARDED_FORMS.map((f) => {
    const s = read(f);
    return { form: f, guarded: !!s && hasMarker(s, "useUnsavedChanges") };
  });
  return {
    available: true as const,
    forms,
    missing: forms.filter((f) => !f.guarded).map((f) => f.form),
  };
}
