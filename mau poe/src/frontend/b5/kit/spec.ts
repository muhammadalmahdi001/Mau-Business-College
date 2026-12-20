/** Declarative description of one service panel. The generic panel renders a form from `fields`, calls the real service through the gateway and renders the result. */
export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "bool"
  | "select"
  | "date"
  | "datetime"
  | "list"
  | "json";
export interface FieldSpec {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  placeholder?: string;
  options?: Array<{ value: string; label?: string }>;
  default?: string | number | boolean;
  min?: number;
  max?: number;
  /** When set the field is placed under this key path ("a.b") in the request instead of at the top level. */
  path?: string;
  /** Only send the field when this other field has the given value (for op-style services). */
  showWhen?: { field: string; equals: string | boolean };
}
export interface PanelSpec {
  code: string;
  title: string;
  group: string;
  blurb: string;
  fields: FieldSpec[];
  /** Roles that can use the panel; informational only: the server decides. 'any' when the service has no role list. */
  roles?: string[] | "any";
  /** Marks panels that change state in a way that cannot be taken back; the UI asks for confirmation first. */
  confirm?: string;
  /** Shape the final request from the coerced values (default: identity). */
  build?: (v: Record<string, unknown>) => unknown;
  /** Name of a result renderer registered in ResultView (default: generic). */
  view?: "generic" | "verdict" | "table" | "timeline";
  /** Run once on open without waiting for submit (read-only dashboards). */
  autorun?: boolean;
}
