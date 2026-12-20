/** Shapes returned by the batch F5 routes (`/f5/hub`, `/f5/screen/:id`, `/f5/run/:code`, `/f5/runs`). */

export type Tone = "success" | "warning" | "danger" | "neutral";
export type FieldKind =
  | "text"
  | "longtext"
  | "number"
  | "date"
  | "datetime"
  | "select"
  | "bool"
  | "lines"
  | "rows";

export interface Opt {
  value: string;
  label: string;
  /** The value of another field this option belongs to (for example the portfolio of an evidence item). */
  scope?: string;
}

export interface FieldModel {
  id: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  help?: string;
  placeholder?: string;
  options?: Opt[] | { lookup: string };
  multi?: boolean;
  min?: number;
  max?: number;
  fields?: FieldModel[];
  dependsOn?: string;
  initial?: unknown;
}

export interface FeatureModel {
  code: string;
  group: string;
  title: string;
  purpose: string;
  fields: FieldModel[];
  last: null | { at: string; tone: Tone; headline: string };
}

export interface GroupModel {
  id: string;
  title: string;
  blurb: string;
  count: number;
}

export interface ScreenModel {
  screen: { id: string; title: string; purpose: string; icon: string };
  groups: GroupModel[];
  features: FeatureModel[];
  lookups: Record<string, Opt[]>;
}

export interface HubScreen {
  id: string;
  title: string;
  purpose: string;
  icon: string;
  features: number;
  groups: number;
  runsThisWeek: number;
}

export interface RunRow {
  id: string;
  code: string;
  by: string;
  at: string;
  subject: string | null;
  tone: Tone;
  headline: string;
  title: string;
  screen?: string | null;
}

export interface HubModel {
  screens: HubScreen[];
  totalFeatures: number;
  recent: RunRow[];
}

export interface SummaryModel {
  headline: string;
  tone: Tone;
  facts?: Array<[string, string]>;
  lists?: Array<{ title: string; items: string[] }>;
}

export interface RunResultModel {
  code: string;
  title: string;
  summary: SummaryModel;
  run: { id: string; at: string; tone: Tone; headline: string };
}

export type Values = Record<string, unknown>;

export interface RecordRowModel {
  id: string;
  kind: string;
  label: string;
  key: string;
  by: string;
  at: string;
  summary: string;
}

export interface RecordsModel {
  rows: RecordRowModel[];
  kinds: Array<{ kind: string; label: string; count: number }>;
}
