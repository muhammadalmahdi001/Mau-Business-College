// A30 UX004 — show the server's {message} next to the field it is about. The API sends one message per request, so
// the field is found by the words the message uses; anything unmatched stays a form-level message.
export type FieldKeys = Record<string, string[]>; // field id -> words that point at it, e.g. { subject: ["subject", "title"] }

export function splitServerError(
  message: string | null | undefined,
  fields: FieldKeys,
): { field: string | null; form: string | null } {
  const m = (message ?? "").trim();
  if (!m) return { field: null, form: null };
  const lower = m.toLowerCase();
  for (const [id, words] of Object.entries(fields)) {
    if (words.some((w) => new RegExp(`\\b${w.toLowerCase()}\\b`).test(lower)))
      return { field: id, form: null };
  }
  return { field: null, form: m };
}

/** Error text for one field id, given the split above. */
export function errorFor(
  split: { field: string | null; form: string | null },
  id: string,
  message: string | null | undefined,
): string | undefined {
  return split.field === id ? (message ?? undefined) : undefined;
}
