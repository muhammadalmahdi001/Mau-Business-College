import { forwardRef, useEffect, useId, useMemo, useRef, useState } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";
import { useLabels, useDesign } from "./provider";
import { useStableId } from "./hooks";
import { Popover } from "./popover";
import { Button, IconButton } from "./actions";
import { formatBytes } from "./format";

/* ------------------------------ Field wrapper ------------------------------ */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  "aria-required"?: true;
}
export interface FieldProps {
  /** Visible label, above the control. Never use a placeholder as the label. */
  label: string;
  /** Help text below the control. Replaced by the error when there is one. */
  help?: string;
  /** Error text: what is wrong and what to do. Shown with an icon so colour is never the only cue. */
  error?: string;
  required?: boolean;
  /** Show "optional" next to the label. */
  optional?: boolean;
  id?: string;
  className?: string;
  /** Receives the props to spread on the control. */
  children: (control: FieldControlProps) => any;
  /** Visually hide the label (only when another visible label names the control). */
  hideLabel?: boolean;
}
export function Field({
  label,
  help,
  error,
  required,
  optional,
  id,
  className,
  children,
  hideLabel,
}: FieldProps) {
  const labels = useLabels();
  const auto = useStableId("f");
  const fid = id ?? auto;
  const msgId = `${fid}-msg`;
  const control: FieldControlProps = {
    id: fid,
    "aria-describedby": error || help ? msgId : undefined,
    "aria-invalid": error ? true : undefined,
    "aria-required": required ? true : undefined,
  };
  return (
    <div className={cx("poe-field", error && "has-error", className)}>
      <label htmlFor={fid} className={cx("poe-field__label", hideLabel && "poe-sr-only")}>
        {label}
        {required ? (
          <span className="poe-field__req"> ({labels.required})</span>
        ) : optional ? (
          <span className="poe-field__opt"> ({labels.optional})</span>
        ) : null}
      </label>
      {children(control)}
      {error ? (
        <p id={msgId} className="poe-field__msg poe-field__msg--error">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : help ? (
        <p id={msgId} className="poe-field__msg">
          {help}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------ Text inputs ------------------------------ */
export interface TextFieldProps {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  hideLabel?: boolean;
  value: string;
  onChange: (value: string, e?: any) => void;
  type?: "text" | "email" | "tel" | "url" | "password" | "search" | "number";
  placeholder?: string;
  autoComplete?: string;
  inputMode?: string;
  name?: string;
  maxLength?: number;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  /** Narrow fields for short values (a code, a year). Never stretch short values full width. */
  width?: "xs" | "sm" | "md" | "full";
  prefix?: any;
  suffix?: any;
  onBlur?: (e: any) => void;
  className?: string;
  id?: string;
}
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  {
    label,
    help,
    error,
    required,
    optional,
    hideLabel,
    value,
    onChange,
    type = "text",
    width = "full",
    prefix,
    suffix,
    className,
    id,
    onBlur,
    ...rest
  }: TextFieldProps,
  ref: any,
) {
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      optional={optional}
      hideLabel={hideLabel}
      id={id}
      className={cx(`poe-field--${width}`, className)}
    >
      {(c) => (
        <span className="poe-input">
          {prefix ? <span className="poe-input__adorn">{prefix}</span> : null}
          <input
            ref={ref}
            className="poe-input__control"
            type={type}
            value={value}
            onChange={(e: any) => onChange(e.target.value, e)}
            onBlur={onBlur}
            {...c}
            {...rest}
          />
          {suffix ? <span className="poe-input__adorn">{suffix}</span> : null}
        </span>
      )}
    </Field>
  );
});

export interface TextAreaProps {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
  id?: string;
  onBlur?: (e: any) => void;
}
/** Multi-line text with a live character count when maxLength is set. */
export function TextArea({
  label,
  help,
  error,
  required,
  optional,
  value,
  onChange,
  rows = 4,
  maxLength,
  className,
  id,
  ...rest
}: TextAreaProps) {
  const labels = useLabels();
  const left = maxLength != null ? maxLength - value.length : null;
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={className}
    >
      {(c) => (
        <>
          <textarea
            className="poe-textarea"
            rows={rows}
            value={value}
            onChange={(e: any) => onChange(e.target.value)}
            {...c}
            {...rest}
          />
          {left != null ? (
            <p className={cx("poe-field__count", left < 0 && "is-over")} aria-live="polite">
              {Math.abs(left)} {left < 0 ? labels.charactersOver : labels.charactersLeft}
            </p>
          ) : null}
        </>
      )}
    </Field>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
export interface SelectProps {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  width?: "xs" | "sm" | "md" | "full";
  className?: string;
  id?: string;
  hideLabel?: boolean;
}
/** A styled native select: best behaviour on phones. For long or searchable lists use Combobox. */
export function Select({
  label,
  help,
  error,
  required,
  optional,
  value,
  onChange,
  options,
  placeholder,
  width = "md",
  className,
  id,
  hideLabel,
  ...rest
}: SelectProps) {
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      optional={optional}
      id={id}
      hideLabel={hideLabel}
      className={cx(`poe-field--${width}`, className)}
    >
      {(c) => (
        <span className="poe-select">
          <select
            className="poe-select__control"
            value={value}
            onChange={(e: any) => onChange(e.target.value)}
            {...c}
            {...rest}
          >
            {placeholder != null ? <option value="">{placeholder}</option> : null}
            {options.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" size={18} className="poe-select__chev" />
        </span>
      )}
    </Field>
  );
}

export interface DateFieldProps {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  value: string;
  onChange: (isoDate: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
}
/** Native date picker (works well on phones), styled to match. The value is an ISO date, yyyy-mm-dd. */
export function DateField({
  label,
  help,
  error,
  required,
  optional,
  value,
  onChange,
  className,
  id,
  ...rest
}: DateFieldProps) {
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      optional={optional}
      id={id}
      className={cx("poe-field--sm", className)}
    >
      {(c) => (
        <span className="poe-input">
          <input
            className="poe-input__control"
            type="date"
            value={value}
            onChange={(e: any) => onChange(e.target.value)}
            {...c}
            {...rest}
          />
        </span>
      )}
    </Field>
  );
}

/* ------------------------------ Checkbox, Radio, Switch ------------------------------ */
export interface CheckboxProps {
  label: any;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  indeterminate?: boolean;
  name?: string;
  error?: string;
  className?: string;
  id?: string;
}
export function Checkbox({
  label,
  help,
  checked,
  onChange,
  disabled,
  indeterminate,
  error,
  className,
  id,
  name,
}: CheckboxProps) {
  const auto = useStableId("cb");
  const cid = id ?? auto;
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <div className={cx("poe-check", error && "has-error", disabled && "is-disabled", className)}>
      <input
        ref={ref}
        id={cid}
        name={name}
        type="checkbox"
        className="poe-check__input"
        checked={checked}
        disabled={disabled}
        aria-describedby={help || error ? `${cid}-d` : undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e: any) => onChange(e.target.checked)}
      />
      <span className="poe-check__box" aria-hidden="true">
        <Icon name={indeterminate ? "minus" : "check"} size={14} strokeWidth={2.5} />
      </span>
      <label htmlFor={cid} className="poe-check__label">
        {label}
      </label>
      {error ? (
        <p id={`${cid}-d`} className="poe-field__msg poe-field__msg--error poe-check__help">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : help ? (
        <p id={`${cid}-d`} className="poe-field__msg poe-check__help">
          {help}
        </p>
      ) : null}
    </div>
  );
}

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}
export interface RadioGroupProps {
  legend: string;
  options: RadioOption[];
  value: string;
  onChange: (value: string) => void;
  help?: string;
  error?: string;
  required?: boolean;
  name?: string;
  orientation?: "vertical" | "horizontal";
  className?: string;
}
export function RadioGroup({
  legend,
  options,
  value,
  onChange,
  help,
  error,
  required,
  name,
  orientation = "vertical",
  className,
}: RadioGroupProps) {
  const labels = useLabels();
  const gid = useStableId("rg");
  const nm = name ?? gid;
  return (
    <fieldset
      className={cx("poe-radiogroup", error && "has-error", className)}
      aria-describedby={error || help ? `${gid}-m` : undefined}
      aria-required={required || undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className="poe-field__label">
        {legend}
        {required ? <span className="poe-field__req"> ({labels.required})</span> : null}
      </legend>
      <div className={cx("poe-radiogroup__list", `is-${orientation}`)}>
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              "poe-radio",
              o.disabled && "is-disabled",
              value === o.value && "is-checked",
            )}
          >
            <input
              type="radio"
              name={nm}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
              className="poe-radio__input"
            />
            <span className="poe-radio__dot" aria-hidden="true" />
            <span className="poe-radio__text">
              <span className="poe-radio__label">{o.label}</span>
              {o.description ? <span className="poe-radio__desc">{o.description}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${gid}-m`} className="poe-field__msg poe-field__msg--error">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : help ? (
        <p id={`${gid}-m`} className="poe-field__msg">
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}

export interface SwitchProps {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}
/** On/off that takes effect immediately. For choices that are saved with a form use Checkbox. */
export function Switch({ label, help, checked, onChange, disabled, className }: SwitchProps) {
  const id = useStableId("sw");
  return (
    <div className={cx("poe-switch", disabled && "is-disabled", className)}>
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={help ? `${id}-h` : undefined}
        disabled={disabled}
        className="poe-switch__track"
        onClick={() => onChange(!checked)}
      >
        <span className="poe-switch__thumb" />
      </button>
      <span className="poe-switch__text">
        <span id={`${id}-l`} className="poe-switch__label">
          {label}
        </span>
        {help ? (
          <span id={`${id}-h`} className="poe-switch__help">
            {help}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/* ------------------------------ Confidence rating ------------------------------ */
export interface RatingOfConfidenceProps {
  value: number | null;
  onChange: (value: number) => void;
  legend?: string;
  lowLabel?: string;
  highLabel?: string;
  className?: string;
}
export function RatingOfConfidence({
  value,
  onChange,
  legend,
  lowLabel,
  highLabel,
  className,
}: RatingOfConfidenceProps) {
  const labels = useLabels();
  const nm = useStableId("conf");
  return (
    <fieldset className={cx("poe-rating", className)}>
      <legend className="poe-field__label">{legend ?? labels.confidence}</legend>
      <div className="poe-rating__row">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={cx("poe-rating__item", value === n && "is-checked")}>
            <input
              type="radio"
              name={nm}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              className="poe-rating__input"
            />
            <span className="poe-rating__num poe-tnum">{n}</span>
          </label>
        ))}
      </div>
      <div className="poe-rating__ends" aria-hidden="true">
        <span>{lowLabel ?? labels.confidenceLow}</span>
        <span>{highLabel ?? labels.confidenceHigh}</span>
      </div>
    </fieldset>
  );
}

/* ------------------------------ Combobox (APG listbox combobox) ------------------------------ */
export interface ComboOption {
  value: string;
  label: string;
  /** Secondary text under the label, e.g. unit and wording of a criterion. */ description?: string;
  group?: string;
  disabled?: boolean;
}
export interface ComboboxBase {
  label: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  /** Static options. */ options?: ComboOption[];
  /** Async options for a query. Called after a short pause while typing. Return the matches. */ loadOptions?: (
    query: string,
  ) => Promise<ComboOption[]>;
  /** Text shown when nothing matches. */ emptyText?: string;
}
export interface ComboboxProps extends ComboboxBase {
  multiple?: false;
  value: string | null;
  onChange: (value: string | null, option?: ComboOption) => void;
}
export interface MultiComboboxProps extends ComboboxBase {
  multiple: true;
  value: string[];
  onChange: (values: string[]) => void;
}

export function Combobox(props: ComboboxProps | MultiComboboxProps) {
  const labels = useLabels();
  const {
    label,
    help,
    error,
    required,
    optional,
    placeholder,
    disabled,
    className,
    options = [],
    loadOptions,
    emptyText,
  } = props;
  const multiple = props.multiple === true;
  const values: string[] = multiple
    ? (props as MultiComboboxProps).value
    : (props as ComboboxProps).value
      ? [(props as ComboboxProps).value as string]
      : [];
  const base = useStableId("cbx");
  const fid = props.id ?? base;
  const listId = `${fid}-list`;
  const input = useRef<HTMLInputElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<ComboOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const known = useRef(new Map<string, ComboOption>());
  for (const o of options) known.current.set(o.value, o);
  for (const o of remote ?? []) known.current.set(o.value, o);

  useEffect(() => {
    if (!loadOptions || !open) return;
    let alive = true;
    setBusy(true);
    const t = window.setTimeout(
      () => {
        loadOptions(query)
          .then((r) => {
            if (alive) {
              setRemote(r);
              setBusy(false);
            }
          })
          .catch(() => {
            if (alive) {
              setRemote([]);
              setBusy(false);
            }
          });
      },
      query ? 250 : 0,
    );
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, open, loadOptions]);

  const shown = useMemo(() => {
    const src = loadOptions ? (remote ?? []) : options;
    const q = query.trim().toLowerCase();
    const list =
      loadOptions || !q
        ? src
        : src.filter((o) => `${o.label} ${o.description ?? ""}`.toLowerCase().includes(q));
    return multiple ? list : list;
  }, [options, remote, query, loadOptions, multiple]);
  useEffect(() => {
    setActive(0);
  }, [query, open]);

  const labelOf = (v: string) => known.current.get(v)?.label ?? v;
  const choose = (o: ComboOption) => {
    if (o.disabled) return;
    if (multiple) {
      const cur = values;
      const next = cur.includes(o.value) ? cur.filter((x) => x !== o.value) : [...cur, o.value];
      (props as MultiComboboxProps).onChange(next);
      setQuery("");
      input.current?.focus();
    } else {
      (props as ComboboxProps).onChange(o.value, o);
      setQuery("");
      setOpen(false);
    }
  };
  const removeValue = (v: string) => {
    if (multiple) (props as MultiComboboxProps).onChange(values.filter((x) => x !== v));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      setActive(Math.max(0, shown.length - 1));
    } else if (e.key === "Enter") {
      if (open && shown[active]) {
        e.preventDefault();
        choose(shown[active]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      } else if (query) setQuery("");
    } else if (e.key === "Backspace" && multiple && !query && values.length)
      removeValue(values[values.length - 1]);
    else if (e.key === "Tab") setOpen(false);
  };
  const single = !multiple && values[0] ? labelOf(values[0]) : "";
  const inputValue = open || multiple ? query : single;
  const activeId = open && shown[active] ? `${listId}-o${active}` : undefined;
  const groups = useMemo(() => {
    const g: Array<{ name: string; items: Array<{ o: ComboOption; i: number }> }> = [];
    shown.forEach((o, i) => {
      const name = o.group ?? "";
      let grp = g.find((x) => x.name === name);
      if (!grp) g.push((grp = { name, items: [] }));
      grp.items.push({ o, i });
    });
    return g;
  }, [shown]);

  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      optional={optional}
      id={fid}
      className={cx("poe-combobox", className)}
    >
      {(c) => (
        <div
          ref={wrap}
          className={cx("poe-combo", open && "is-open", disabled && "is-disabled")}
          onClick={() => {
            if (!disabled) {
              input.current?.focus();
              setOpen(true);
            }
          }}
        >
          {multiple
            ? values.map((v) => (
                <span key={v} className="poe-combo__chip">
                  <span>{labelOf(v)}</span>
                  <button
                    type="button"
                    className="poe-combo__chip-x"
                    aria-label={`${labels.remove}: ${labelOf(v)}`}
                    onClick={(e: any) => {
                      e.stopPropagation();
                      removeValue(v);
                    }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </span>
              ))
            : null}
          <input
            ref={input}
            {...c}
            role="combobox"
            type="text"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeId}
            className="poe-combo__input"
            value={inputValue}
            placeholder={!values.length || !multiple ? placeholder : undefined}
            disabled={disabled}
            onChange={(e: any) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              setQuery("");
            }}
            onKeyDown={onKey as any}
          />
          <Icon name="chevron-down" size={18} className="poe-combo__chev" />
          <Popover anchor={wrap} open={open} matchWidth className="poe-combo__popover">
            <ul
              id={listId}
              role="listbox"
              aria-multiselectable={multiple || undefined}
              aria-label={label}
              className="poe-combo__list"
            >
              {groups.map((g) => (
                <li key={g.name || "_"} role="presentation" className="poe-combo__group">
                  {g.name ? (
                    <div className="poe-combo__group-label" role="presentation">
                      {g.name}
                    </div>
                  ) : null}
                  <ul role="presentation" className="poe-combo__sub">
                    {g.items.map(({ o, i }) => (
                      <li
                        key={o.value}
                        id={`${listId}-o${i}`}
                        role="option"
                        aria-selected={values.includes(o.value)}
                        aria-disabled={o.disabled || undefined}
                        className={cx(
                          "poe-combo__option",
                          i === active && "is-active",
                          values.includes(o.value) && "is-selected",
                        )}
                        onMouseDown={(e: any) => e.preventDefault()}
                        onMouseMove={() => setActive(i)}
                        onClick={() => choose(o)}
                      >
                        <span className="poe-combo__text">
                          <span className="poe-combo__label">{o.label}</span>
                          {o.description ? (
                            <span className="poe-combo__desc">{o.description}</span>
                          ) : null}
                        </span>
                        {values.includes(o.value) ? <Icon name="check" size={18} /> : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {!shown.length ? (
                <li role="presentation" className="poe-combo__empty">
                  {busy
                    ? labels.loading
                    : (emptyText ?? (query ? labels.noResults : labels.noOptions))}
                </li>
              ) : null}
            </ul>
          </Popover>
        </div>
      )}
    </Field>
  );
}

/* ------------------------------ File drop ------------------------------ */
export interface FileDropProps {
  label?: string;
  files: File[];
  onChange: (files: File[]) => void;
  /** Same format as the HTML accept attribute, e.g. "image/*,video/*,application/pdf". */
  accept?: string;
  maxSizeBytes?: number;
  maxFiles?: number;
  multiple?: boolean;
  /** Offer a camera-first button. Opens the rear camera on phones. */
  capture?: boolean;
  help?: string;
  error?: string;
  disabled?: boolean;
  /** Called with plain-language reasons when files are turned away. */
  onReject?: (messages: string[]) => void;
  className?: string;
}
function acceptMatches(file: File, accept?: string): boolean {
  if (!accept) return true;
  return accept
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((a) =>
      a.startsWith(".")
        ? file.name.toLowerCase().endsWith(a)
        : a.endsWith("/*")
          ? file.type.toLowerCase().startsWith(a.slice(0, -1))
          : file.type.toLowerCase() === a,
    );
}
export function FileDrop({
  label,
  files,
  onChange,
  accept,
  maxSizeBytes,
  maxFiles = 10,
  multiple = true,
  capture = true,
  help,
  error,
  disabled,
  onReject,
  className,
}: FileDropProps) {
  const labels = useLabels();
  const { locale } = useDesign();
  const id = useStableId("fd");
  const pick = useRef<HTMLInputElement | null>(null);
  const cam = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

  useEffect(() => {
    const next: Record<string, string> = {};
    const made: string[] = [];
    for (const f of files)
      if (f.type.startsWith("image/")) {
        const k = key(f);
        next[k] = urls[k] ?? URL.createObjectURL(f);
        if (!urls[k]) made.push(next[k]);
      }
    for (const [k, u] of Object.entries(urls)) if (!next[k]) URL.revokeObjectURL(u);
    setUrls(next);
  }, [files]);
  useEffect(
    () => () => {
      Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const take = (incoming: File[]) => {
    const msgs: string[] = [];
    const ok: File[] = [];
    for (const f of incoming) {
      if (!acceptMatches(f, accept)) {
        msgs.push(`${f.name} ${labels.fileTypeNotAllowed}`);
        continue;
      }
      if (maxSizeBytes && f.size > maxSizeBytes) {
        msgs.push(`${f.name} ${labels.fileTooBig} ${formatBytes(maxSizeBytes, locale)}.`);
        continue;
      }
      if (files.some((x) => key(x) === key(f)) || ok.some((x) => key(x) === key(f))) continue;
      ok.push(f);
    }
    let next = multiple ? [...files, ...ok] : ok.slice(0, 1);
    if (next.length > maxFiles) {
      msgs.push(`${labels.tooManyFiles} ${maxFiles}.`);
      next = next.slice(0, maxFiles);
    }
    setProblems(msgs);
    if (msgs.length) onReject?.(msgs);
    if (ok.length) onChange(next);
  };
  const remove = (f: File) => {
    onChange(files.filter((x) => key(x) !== key(f)));
    setProblems([]);
  };
  const shownError = error ?? (problems.length ? problems.join(" ") : undefined);

  return (
    <div className={cx("poe-filedrop", className)}>
      {label ? (
        <p className="poe-field__label" id={`${id}-l`}>
          {label}
        </p>
      ) : null}
      <div
        className={cx(
          "poe-filedrop__zone",
          over && "is-over",
          disabled && "is-disabled",
          shownError && "has-error",
        )}
        role="group"
        aria-labelledby={label ? `${id}-l` : undefined}
        onDragOver={(e: any) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e: any) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) take(Array.from(e.dataTransfer?.files ?? []));
        }}
      >
        <Icon name="cloud-upload" size={32} className="poe-filedrop__icon" />
        <p className="poe-filedrop__title">{labels.dropFiles}</p>
        <p className="poe-filedrop__sub">{labels.orDragHere}</p>
        <div className="poe-filedrop__actions">
          {capture ? (
            <Button
              variant="primary"
              size="L"
              leadingIcon="camera"
              onClick={() => cam.current?.click()}
              disabled={disabled}
            >
              {labels.takePhoto}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="L"
            leadingIcon="upload"
            onClick={() => pick.current?.click()}
            disabled={disabled}
          >
            {labels.chooseFiles}
          </Button>
        </div>
        <input
          ref={pick}
          type="file"
          className="poe-sr-only"
          tabIndex={-1}
          aria-hidden="true"
          accept={accept}
          multiple={multiple}
          onChange={(e: any) => {
            take(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <input
          ref={cam}
          type="file"
          className="poe-sr-only"
          tabIndex={-1}
          aria-hidden="true"
          accept="image/*,video/*"
          capture="environment"
          onChange={(e: any) => {
            take(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
      {shownError ? (
        <p className="poe-field__msg poe-field__msg--error" role="alert">
          <Icon name="alert" size={16} />
          <span>{shownError}</span>
        </p>
      ) : help ? (
        <p className="poe-field__msg">{help}</p>
      ) : null}
      {files.length ? (
        <ul className="poe-filedrop__list" role="list">
          {files.map((f) => {
            const u = urls[key(f)];
            return (
              <li key={key(f)} className="poe-filedrop__file">
                <span className="poe-filedrop__thumb" aria-hidden={u ? undefined : true}>
                  {u ? (
                    <img src={u} alt={`${labels.previewOf} ${f.name}`} />
                  ) : (
                    <Icon
                      name={
                        f.type.startsWith("video/")
                          ? "video"
                          : f.type.startsWith("audio/")
                            ? "mic"
                            : "file"
                      }
                      size={22}
                    />
                  )}
                </span>
                <span className="poe-filedrop__meta">
                  <span className="poe-filedrop__name">{f.name}</span>
                  <span className="poe-filedrop__size poe-tnum">{formatBytes(f.size, locale)}</span>
                </span>
                <IconButton
                  icon="x"
                  label={`${labels.removeFile}: ${f.name}`}
                  variant="tertiary"
                  size="S"
                  onClick={() => remove(f)}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/* ------------------------------ Stepper ------------------------------ */
export interface StepperStep {
  id: string;
  label: string;
  description?: string;
}
export interface StepperProps {
  steps: StepperStep[];
  /** Zero-based index of the current step. */
  current: number;
  /** Called when a completed step is chosen. Later steps cannot be jumped to. */
  onStepClick?: (index: number) => void;
  label?: string;
  className?: string;
}
export function Stepper({ steps, current, onStepClick, label, className }: StepperProps) {
  const labels = useLabels();
  return (
    <nav className={cx("poe-stepper", className)} aria-label={label ?? labels.step}>
      <p className="poe-stepper__compact poe-tnum">
        <span className="poe-stepper__count">
          {labels.step} {current + 1} {labels.stepOf} {steps.length}
        </span>
        <span className="poe-stepper__now">{steps[current]?.label}</span>
      </p>
      <div className="poe-stepper__bar" aria-hidden="true">
        {steps.map((s, i) => (
          <span
            key={s.id}
            className={cx(
              "poe-stepper__seg",
              i < current && "is-done",
              i === current && "is-current",
            )}
          />
        ))}
      </div>
      <ol className="poe-stepper__list">
        {steps.map((s, i) => {
          const state = i < current ? "done" : i === current ? "current" : "todo";
          const status =
            state === "done"
              ? labels.stepDone
              : state === "current"
                ? labels.stepCurrent
                : labels.stepTodo;
          const inner = (
            <>
              <span className="poe-stepper__dot poe-tnum" aria-hidden="true">
                {state === "done" ? <Icon name="check" size={16} strokeWidth={2.4} /> : i + 1}
              </span>
              <span className="poe-stepper__text">
                <span className="poe-stepper__label">{s.label}</span>
                {s.description ? <span className="poe-stepper__desc">{s.description}</span> : null}
                <span className="poe-sr-only">, {status}</span>
              </span>
            </>
          );
          return (
            <li
              key={s.id}
              className={cx("poe-stepper__step", `is-${state}`)}
              aria-current={state === "current" ? "step" : undefined}
            >
              {state === "done" && onStepClick ? (
                <button type="button" className="poe-stepper__btn" onClick={() => onStepClick(i)}>
                  {inner}
                </button>
              ) : (
                <span className="poe-stepper__btn">{inner}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
