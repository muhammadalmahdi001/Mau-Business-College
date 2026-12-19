// A40 UX022 — form draft preservation. Policy for the client's sessionStorage drafts: a draft key is per form and per person, expires after 24 hours, and never stores passwords, PINs, tokens or ID numbers. The same rules validate a draft and strip unsafe fields; `coverage` lists which guarded forms use `useFormDraft`.
import {
  DRAFT_TTL_HOURS,
  GUARDED_FORMS,
  draftKey,
  draftProblem,
  hasMarker,
  stripSensitive,
} from "./a40-ux-rules.js";
import { available, read } from "./ui-source-kit.js";
import { fail } from "./a35-kit.js";
export const policy = (userId: string, form: string) => ({
  key: draftKey(form, userId),
  ttlHours: DRAFT_TTL_HOURS,
  storage: "sessionStorage",
});
export const check = (form: string, fields: Record<string, unknown>) => {
  const bad = draftProblem(form, fields);
  return bad ? fail(400, bad) : { ok: true, safeFields: Object.keys(stripSensitive(fields)) };
};
export function coverage() {
  if (!available())
    return { available: false as const, forms: [] as { form: string; usesDraft: boolean }[] };
  return {
    available: true as const,
    forms: GUARDED_FORMS.map((f) => ({
      form: f,
      usesDraft: hasMarker(read(f) ?? "", "useFormDraft"),
    })),
  };
}
