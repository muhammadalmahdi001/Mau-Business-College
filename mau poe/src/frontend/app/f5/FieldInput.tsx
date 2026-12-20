import { Button, Checkbox, DateField, Select, TextArea, TextField } from "../design";
import { useT } from "../i18n/i18n";
import type { FieldModel, Opt, Values } from "./models";

/**
 * One question of a feature form. The kind of the field decides the control: short text, long text, a number, a date,
 * a drop-down, a tick box, a list with one entry per line, or a table of rows (where every row has its own fields).
 * Lists of choices (portfolios, evidence, criteria ...) arrive from the server so a person only sees what they may use.
 */
export interface FieldInputProps {
  field: FieldModel;
  value: unknown;
  onChange: (value: unknown) => void;
  lookups: Record<string, Opt[]>;
  /** Values of the form this field lives in, used to narrow choices (for example criteria of the chosen unit). */
  siblings: Values;
  /** Values of the outer form, for fields inside a row. */
  outer?: Values;
  error?: string;
  idPrefix: string;
}

export function optionsOf(field: FieldModel, lookups: Record<string, Opt[]>): Opt[] {
  if (!field.options) return [];
  return Array.isArray(field.options) ? field.options : (lookups[field.options.lookup] ?? []);
}

/** Options narrowed by a controlling field: only choices that belong to what is chosen there. */
export function visibleOptions(
  field: FieldModel,
  lookups: Record<string, Opt[]>,
  siblings: Values,
  outer?: Values,
): Opt[] {
  const all = optionsOf(field, lookups);
  if (!field.dependsOn) return all;
  const chosen = siblings[field.dependsOn] ?? outer?.[field.dependsOn];
  if (chosen === undefined || chosen === "" || (Array.isArray(chosen) && chosen.length === 0))
    return all;
  const wanted = new Set(Array.isArray(chosen) ? chosen.map(String) : [String(chosen)]);
  const scoped = all.filter((o) => o.scope === undefined || wanted.has(o.scope));
  return scoped.length ? scoped : all;
}

export function emptyValue(field: FieldModel): unknown {
  if (field.initial !== undefined) return field.initial;
  switch (field.kind) {
    case "bool":
      return false;
    case "lines":
      return "";
    case "rows":
      return [];
    case "select":
      return field.multi ? [] : "";
    default:
      return "";
  }
}

export function emptyRow(fields: FieldModel[]): Values {
  return Object.fromEntries(fields.map((f) => [f.id, emptyValue(f)]));
}

/** Drops empty answers so optional questions are simply absent when they reach the server. */
export function cleanValues(fields: FieldModel[], values: Values): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = values[f.id];
    if (f.kind === "bool") {
      out[f.id] = !!v;
      continue;
    }
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0 && f.kind !== "rows") continue;
    if (f.kind === "rows") {
      const rows = (v as Values[]).map((r) => cleanValues(f.fields ?? [], r));
      if (rows.length) out[f.id] = rows;
      continue;
    }
    if (f.kind === "number") out[f.id] = Number(v);
    else out[f.id] = v;
  }
  return out;
}

export function FieldInput({
  field,
  value,
  onChange,
  lookups,
  siblings,
  outer,
  error,
  idPrefix,
}: FieldInputProps) {
  const t = useT();
  const id = `${idPrefix}-${field.id}`;
  const optional = !field.required && field.kind !== "bool";
  const common = {
    label: field.label,
    help: field.help,
    error,
    required: !!field.required,
    optional,
    id,
  };

  switch (field.kind) {
    case "text":
      return (
        <TextField
          {...common}
          value={String(value ?? "")}
          onChange={onChange}
          placeholder={field.placeholder}
          width="md"
          maxLength={field.max ?? 300}
        />
      );
    case "longtext":
      return (
        <TextArea
          {...common}
          value={String(value ?? "")}
          onChange={onChange}
          placeholder={field.placeholder}
          rows={4}
          maxLength={field.max}
        />
      );
    case "number":
      return (
        <TextField
          {...common}
          value={String(value ?? "")}
          onChange={onChange}
          type="number"
          inputMode="decimal"
          width="sm"
          placeholder={
            field.min !== undefined && field.max !== undefined
              ? `${field.min}–${field.max}`
              : undefined
          }
        />
      );
    case "date":
      return <DateField {...common} value={String(value ?? "")} onChange={onChange} />;
    case "datetime":
      return (
        <TextField
          {...common}
          value={String(value ?? "").slice(0, 16)}
          onChange={(v) => onChange(v)}
          type="text"
          placeholder="2026-03-14T09:30"
          width="md"
          help={field.help ?? t("f5.help.datetime")}
        />
      );
    case "bool":
      return (
        <Checkbox
          label={field.label}
          help={field.help}
          checked={!!value}
          onChange={onChange}
          error={error}
          id={id}
        />
      );
    case "lines":
      return (
        <TextArea
          {...common}
          value={Array.isArray(value) ? (value as string[]).join("\n") : String(value ?? "")}
          onChange={onChange}
          rows={3}
          help={field.help ?? t("f5.help.lines")}
        />
      );
    case "select":
      return field.multi ? (
        <MultiSelect {...{ field, value, onChange, lookups, siblings, outer, error, id }} />
      ) : (
        <SingleSelect
          {...{ field, value, onChange, lookups, siblings, outer, error, id, optional }}
        />
      );
    case "rows":
      return <RowsInput {...{ field, value, onChange, lookups, siblings, error, idPrefix: id }} />;
  }
}

function SingleSelect({
  field,
  value,
  onChange,
  lookups,
  siblings,
  outer,
  error,
  id,
  optional,
}: Pick<
  FieldInputProps,
  "field" | "value" | "onChange" | "lookups" | "siblings" | "outer" | "error"
> & {
  id: string;
  optional: boolean;
}) {
  const t = useT();
  const opts = visibleOptions(field, lookups, siblings, outer);
  const empty = opts.length === 0 && !Array.isArray(field.options);
  return (
    <Select
      label={field.label}
      help={empty ? t("f5.help.no_choices") : field.help}
      error={error}
      required={!!field.required}
      optional={optional}
      id={id}
      value={String(value ?? "")}
      onChange={onChange}
      placeholder={t("f5.choose")}
      options={opts.map((o) => ({ value: o.value, label: o.label }))}
      width="md"
    />
  );
}

function MultiSelect({
  field,
  value,
  onChange,
  lookups,
  siblings,
  outer,
  error,
  id,
}: Pick<
  FieldInputProps,
  "field" | "value" | "onChange" | "lookups" | "siblings" | "outer" | "error"
> & {
  id: string;
}) {
  const t = useT();
  const opts = visibleOptions(field, lookups, siblings, outer);
  const chosen = new Set(Array.isArray(value) ? (value as string[]) : []);
  const toggle = (v: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(v);
    else next.delete(v);
    onChange([...next]);
  };
  return (
    <fieldset className="poe-f5-multi" aria-describedby={error ? `${id}-err` : undefined}>
      <legend>
        {field.label}
        {!field.required ? <span className="poe-muted"> {t("f5.optional")}</span> : null}
      </legend>
      {field.help ? <p className="poe-muted poe-f5-multi__help">{field.help}</p> : null}
      {opts.length === 0 ? <p className="poe-muted">{t("f5.help.no_choices")}</p> : null}
      <div className="poe-f5-multi__list">
        {opts.map((o) => (
          <Checkbox
            key={o.value}
            label={o.label}
            checked={chosen.has(o.value)}
            onChange={(on) => toggle(o.value, on)}
          />
        ))}
      </div>
      {error ? (
        <p className="poe-f5-error" id={`${id}-err`}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function RowsInput({
  field,
  value,
  onChange,
  lookups,
  siblings,
  error,
  idPrefix,
}: Pick<FieldInputProps, "field" | "value" | "onChange" | "lookups" | "siblings" | "error"> & {
  idPrefix: string;
}) {
  const t = useT();
  const rows = Array.isArray(value) ? (value as Values[]) : [];
  const cols = field.fields ?? [];
  const setRow = (i: number, key: string, v: unknown) =>
    onChange(rows.map((r, n) => (n === i ? { ...r, [key]: v } : r)));
  return (
    <fieldset className="poe-f5-rows" aria-describedby={error ? `${idPrefix}-err` : undefined}>
      <legend>
        {field.label}
        {!field.required ? <span className="poe-muted"> {t("f5.optional")}</span> : null}
      </legend>
      {field.help ? <p className="poe-muted">{field.help}</p> : null}
      {rows.length === 0 ? <p className="poe-muted">{t("f5.rows.none")}</p> : null}
      <ol className="poe-f5-rows__list">
        {rows.map((row, i) => (
          <li key={i} className="poe-f5-row">
            <div className="poe-f5-row__head">
              <strong>{t("f5.rows.row", { n: i + 1 })}</strong>
              <Button
                size="S"
                variant="tertiary"
                onClick={() => onChange(rows.filter((_, n) => n !== i))}
              >
                {t("f5.rows.remove")}
              </Button>
            </div>
            <div className="poe-f5-row__fields">
              {cols.map((c) => (
                <FieldInput
                  key={c.id}
                  field={c}
                  value={row[c.id]}
                  onChange={(v) => setRow(i, c.id, v)}
                  lookups={lookups}
                  siblings={row}
                  outer={siblings}
                  idPrefix={`${idPrefix}-${i}`}
                />
              ))}
            </div>
          </li>
        ))}
      </ol>
      <Button size="S" variant="secondary" onClick={() => onChange([...rows, emptyRow(cols)])}>
        {rows.length ? t("f5.rows.add_another") : t("f5.rows.add")}
      </Button>
      {error ? (
        <p className="poe-f5-error" id={`${idPrefix}-err`}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
