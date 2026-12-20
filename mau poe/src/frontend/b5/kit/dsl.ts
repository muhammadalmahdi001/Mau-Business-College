import type { FieldSpec, PanelSpec } from "./spec";
type O<T extends FieldSpec> = Partial<Omit<T, "name" | "label" | "type">>;
export const text = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "text",
  ...o,
});
export const area = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "textarea",
  ...o,
});
export const num = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "number",
  ...o,
});
export const bool = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "bool",
  ...o,
});
export const date = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "date",
  ...o,
});
export const when = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "datetime",
  ...o,
});
export const list = (name: string, label: string, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "list",
  help: "One per line or comma-separated.",
  ...o,
});
export const json = (name: string, label: string, v: unknown, o: O<FieldSpec> = {}): FieldSpec => ({
  name,
  label,
  type: "json",
  default: JSON.stringify(v, null, 2),
  ...o,
});
/** A request given as one JSON object, prefilled with a working example. Used for services whose input is a document (rules, rows, configuration) rather than a few scalars. */
export const body = (sample: unknown, label = "Request (JSON)"): FieldSpec => ({
  name: "__body",
  label,
  type: "json",
  required: true,
  default: JSON.stringify(sample, null, 2),
});
export const sel = (
  name: string,
  label: string,
  options: string[],
  o: O<FieldSpec> = {},
): FieldSpec => ({
  name,
  label,
  type: "select",
  required: true,
  default: options[0],
  options: options.map((value) => ({ value })),
  ...o,
});
/** op-style services: the `op` selector decides which of the other fields are sent. */
export const op = (ops: string[]): FieldSpec => sel("op", "Operation", ops);
export const on = (opName: string, f: FieldSpec): FieldSpec => ({
  ...f,
  showWhen: { field: "op", equals: opName },
});
export function panel(
  code: string,
  group: string,
  title: string,
  blurb: string,
  fields: FieldSpec[],
  extra: Partial<PanelSpec> = {},
): PanelSpec {
  return { code, group, title, blurb, fields, ...extra };
}
