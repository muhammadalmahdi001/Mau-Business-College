/** Minimal, explicit contract checking for integrations: a documented field list is compared with what the other system really returns. */
export type FieldType =
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "array"
  | "object"
  | "?string"
  | "?number"
  | "?date"
  | "?array";
export type Shape = Record<string, FieldType>;
const SHAPE_TYPES = new Set<string>([
  "string",
  "number",
  "boolean",
  "date",
  "array",
  "object",
  "?string",
  "?number",
  "?date",
  "?array",
]);
export const validShape = (s: unknown): s is Shape =>
  !!s &&
  typeof s === "object" &&
  !Array.isArray(s) &&
  Object.values(s as object).every((t) => SHAPE_TYPES.has(String(t))) &&
  Object.keys(s as object).length > 0;
const isType = (v: unknown, t: string): boolean => {
  switch (t) {
    case "string":
      return typeof v === "string" && v.length > 0;
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "boolean":
      return typeof v === "boolean";
    case "date":
      return typeof v === "string" && !Number.isNaN(Date.parse(v));
    case "array":
      return Array.isArray(v);
    case "object":
      return !!v && typeof v === "object" && !Array.isArray(v);
    default:
      return false;
  }
};
/** Problems found when comparing one returned item with the documented shape; an optional field (?type) may be absent or null but, when present, must have the type. */
export function checkItem(item: unknown, shape: Shape, label = "item"): string[] {
  if (!item || typeof item !== "object") return [`${label} is not an object`];
  const o = item as Record<string, unknown>;
  const out: string[] = [];
  for (const [k, t] of Object.entries(shape)) {
    const opt = t.startsWith("?");
    const base = opt ? t.slice(1) : t;
    const v = o[k];
    if (v === undefined || v === null) {
      if (!opt) out.push(`${label}: required field '${k}' is missing`);
      continue;
    }
    if (!isType(v, base))
      out.push(
        `${label}: field '${k}' should be ${base} but is ${Array.isArray(v) ? "an array" : typeof v}`,
      );
  }
  return out;
}
export function checkSample(
  items: unknown[],
  shape: Shape,
  minItems = 1,
): { ok: boolean; checked: number; problems: string[] } {
  const problems: string[] = [];
  if (items.length < minItems)
    problems.push(
      `the system returned ${items.length} item(s); at least ${minItems} are needed to verify the contract`,
    );
  items
    .slice(0, 20)
    .forEach((it, k) => problems.push(...checkItem(it, shape, `item ${k + 1}`).slice(0, 5)));
  return {
    ok: problems.length === 0,
    checked: Math.min(items.length, 20),
    problems: problems.slice(0, 40),
  };
}
