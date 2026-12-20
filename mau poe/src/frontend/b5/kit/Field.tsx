import { useId } from "react";
import type { FieldSpec } from "./spec";
interface Props {
  f: FieldSpec;
  value: string | boolean;
  error?: string;
  onChange: (v: string | boolean) => void;
  disabled?: boolean;
}
/** One labelled control. Errors are tied to the control with aria-describedby so screen readers read them with the label. */
export function Field({ f, value, error, onChange, disabled }: Props) {
  const id = useId();
  const hid = `${id}-h`;
  const eid = `${id}-e`;
  const described = [f.help ? hid : "", error ? eid : ""].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    "aria-describedby": described,
    "aria-invalid": error ? true : undefined,
    "aria-required": f.required || undefined,
    disabled,
    name: f.name,
  } as const;
  let control;
  if (f.type === "bool")
    control = (
      <input
        {...common}
        type="checkbox"
        checked={Boolean(value)}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  else if (f.type === "select")
    control = (
      <select {...common} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {!f.required && <option value="">(not set)</option>}
        {f.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label ?? o.value}
          </option>
        ))}
      </select>
    );
  else if (f.type === "textarea" || f.type === "json" || f.type === "list")
    control = (
      <textarea
        {...common}
        rows={f.type === "json" ? 8 : 3}
        spellCheck={false}
        className={f.type === "json" ? "mono" : undefined}
        placeholder={f.placeholder}
        value={String(value)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  else
    control = (
      <input
        {...common}
        type={
          f.type === "number"
            ? "number"
            : f.type === "date"
              ? "date"
              : f.type === "datetime"
                ? "datetime-local"
                : "text"
        }
        min={f.min}
        max={f.max}
        step={f.type === "number" ? "any" : undefined}
        placeholder={f.placeholder}
        value={String(value)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return (
    <div className={`field${error ? " has-error" : ""}${f.type === "bool" ? " field-bool" : ""}`}>
      <label htmlFor={id}>
        {f.label}
        {f.required && (
          <span aria-hidden="true" className="req">
            {" "}
            *
          </span>
        )}
      </label>
      {control}
      {f.help && (
        <p id={hid} className="help">
          {f.help}
        </p>
      )}
      {error && (
        <p id={eid} className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
