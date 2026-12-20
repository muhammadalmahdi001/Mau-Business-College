import {
  ButtonHTMLAttributes,
  ChangeEvent,
  DragEvent,
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Async } from "../lib/hooks";
import { Arc, I } from "./icons";
import { fmtBytes, titleCase } from "../lib/format";
import { tone } from "../lib/labels";
import { useToast } from "../state/toast";

/* ───────────── buttons ───────────── */
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "ghost" | "danger" | "";
  size?: "sm" | "xs" | "";
  loading?: boolean;
  block?: boolean;
}
export function Button({
  variant = "",
  size = "",
  loading,
  block,
  className = "",
  children,
  disabled,
  type = "button",
  ...rest
}: BtnProps) {
  return (
    <button
      type={type}
      className={`btn ${variant} ${size} ${block ? "block" : ""} ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="spin" />}
      {children}
    </button>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const toast = useToast();
  return (
    <Button
      size="xs"
      variant="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.ok("Copied to clipboard");
        } catch {
          toast.fail("Copy is not available in this browser");
        }
      }}
    >
      <I.copy width={13} /> {label}
    </Button>
  );
}

/* ───────────── layout ───────────── */
export function PageHead({
  title,
  lead,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && (
          <div className="eyebrow row gap-sm">
            <span className="star" />
            {eyebrow}
          </div>
        )}
        <h1>{title}</h1>
        {lead && <div className="lead">{lead}</div>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  sub,
  actions,
  children,
  className = "",
  tight,
  glow,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  tight?: boolean;
  glow?: boolean;
}) {
  return (
    <div className={`card ${tight ? "tight" : ""} ${glow ? "glow" : ""} ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            <h3>{title}</h3>
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Divider({ children }: { children: ReactNode }) {
  return <div className="divider-label">{children}</div>;
}

export function Details({ summary, children, open }: { summary: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details className="details" open={open}>
      <summary>{summary}</summary>
      <div>{children}</div>
    </details>
  );
}

/* ───────────── states ───────────── */
export function Loader({ text = "Loading" }: { text?: string }) {
  return (
    <div className="loader">
      <span className="star" />
      <span>{text}…</span>
    </div>
  );
}

export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Arc className="arc" />
      <h3>{title}</h3>
      {children && <div>{children}</div>}
      {action && <div className="mt">{action}</div>}
    </div>
  );
}

export function Alert({
  kind = "info",
  title,
  children,
  action,
}: {
  kind?: "info" | "ok" | "warn" | "bad";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon = kind === "ok" ? I.check : kind === "info" ? I.info : I.alert;
  return (
    <div className={`alert ${kind === "info" ? "" : kind}`} role={kind === "bad" ? "alert" : undefined}>
      <Icon className="ico" />
      <div style={{ flex: 1, minWidth: 0 }}>
        {title && <b>{title}</b>}
        {children}
      </div>
      {action}
    </div>
  );
}

/** Renders loading / error / data for an Async result. */
export function AsyncView<T>({
  state,
  children,
  empty,
  loadingText,
}: {
  state: Async<T>;
  children: (d: T) => ReactNode;
  empty?: (d: T) => boolean;
  loadingText?: string;
}) {
  if (state.loading && state.data === undefined) return <Loader text={loadingText} />;
  if (state.error && state.data === undefined)
    return (
      <Alert
        kind="bad"
        title="Could not load this"
        action={
          <Button size="sm" onClick={() => state.reload()}>
            Try again
          </Button>
        }
      >
        {state.error}
      </Alert>
    );
  if (state.data === undefined) return null;
  if (empty && empty(state.data)) return null;
  return <>{children(state.data)}</>;
}

export function ErrorLine({ error }: { error?: string | null }) {
  return error ? <Alert kind="bad">{error}</Alert> : null;
}

/* ───────────── badges ───────────── */
export function Badge({ children, kind = "", dot }: { children: ReactNode; kind?: string; dot?: boolean }) {
  return <span className={`badge ${kind} ${dot ? "dot" : ""}`}>{children}</span>;
}
export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  return status ? (
    <Badge kind={tone(status)} dot>
      {label || titleCase(status)}
    </Badge>
  ) : null;
}
export function Tag({ children, onRemove }: { children: ReactNode; onRemove?: () => void }) {
  return (
    <span className="tag">
      {children}
      {onRemove && (
        <button type="button" aria-label="Remove" onClick={onRemove}>
          ×
        </button>
      )}
    </span>
  );
}

/* ───────────── form controls ───────────── */
export function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`}>
      {label && <label>{label}</label>}
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
export function TextInput({
  label,
  hint,
  className = "",
  ...p
}: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode }) {
  return (
    <Field label={label} hint={hint} className={className}>
      <input className="input" {...p} />
    </Field>
  );
}
export function TextArea({
  label,
  hint,
  mono,
  tall,
  className = "",
  ...p
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  mono?: boolean;
  tall?: boolean;
}) {
  return (
    <Field label={label} hint={hint} className={className}>
      <textarea className={`textarea ${mono ? "mono" : ""} ${tall ? "tall" : ""}`} {...p} />
    </Field>
  );
}
export function NumberInput({
  label,
  hint,
  value,
  onChange,
  className = "",
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  label?: ReactNode;
  hint?: ReactNode;
  value: number | string | undefined | null;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <Field label={label} hint={hint} className={className}>
      <input
        className="input"
        type="number"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        {...p}
      />
    </Field>
  );
}
export interface Opt {
  value: string;
  label: string;
}
export function Select({
  label,
  hint,
  options,
  value,
  onChange,
  placeholder,
  className = "",
  size,
  ...p
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "size"> & {
  label?: ReactNode;
  hint?: ReactNode;
  options: (Opt | string)[];
  onChange: (v: string) => void;
  placeholder?: string;
  size?: "sm";
}) {
  return (
    <Field label={label} hint={hint} className={className}>
      <select
        className={`select ${size || ""}`}
        value={value ?? ""}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
        {...p}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) =>
          typeof o === "string" ? (
            <option key={o} value={o}>
              {titleCase(o)}
            </option>
          ) : (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ),
        )}
      </select>
    </Field>
  );
}
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="row gap-sm" style={{ cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1 }}>
      <span className="switch">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <i />
      </span>
      {label && <span className="soft">{label}</span>}
    </label>
  );
}
export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
export function Segmented({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: (Opt | string)[];
}) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => {
        const v = typeof o === "string" ? o : o.value;
        const l = typeof o === "string" ? titleCase(o) : o.label;
        return (
          <button key={v} type="button" className={value === v ? "on" : ""} onClick={() => onChange(v)}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function TagInput({
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const v = draft.trim().replace(/,$/, "");
    if (v && !value.includes(v)) onChange([...value, v]);
    setDraft("");
  };
  return (
    <Field label={label} hint={hint}>
      <div className="chip-input">
        {value.map((t) => (
          <Tag key={t} onRemove={() => onChange(value.filter((x) => x !== t))}>
            {t}
          </Tag>
        ))}
        <input
          value={draft}
          placeholder={placeholder || "Type and press Enter"}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              commit();
            } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
          }}
        />
      </div>
    </Field>
  );
}

export function DropZone({
  onFile,
  accept,
  title = "Drop a file here",
  hint,
  file,
}: {
  onFile: (f: File) => void;
  accept?: string;
  title?: string;
  hint?: ReactNode;
  file?: File | null;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };
  return (
    <div
      className={`dropzone ${over ? "over" : ""}`}
      onClick={() => ref.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") ref.current?.click();
      }}
    >
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
      {file ? (
        <>
          <strong>{file.name}</strong>
          <span>{fmtBytes(file.size)} · click to choose a different file</span>
        </>
      ) : (
        <>
          <strong>{title}</strong>
          <span>
            or click to browse{hint ? " · " : ""}
            {hint}
          </span>
        </>
      )}
    </div>
  );
}

/* ───────────── tabs ───────────── */
export interface TabDef {
  id: string;
  label: ReactNode;
  count?: number | string;
  hidden?: boolean;
}
export function Tabs({ tabs, value, onChange }: { tabs: TabDef[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={value === t.id}
            className={value === t.id ? "on" : ""}
            onClick={() => onChange(t.id)}
          >
            {t.label}
            {t.count !== undefined && t.count !== "" && <span className="count">{t.count}</span>}
          </button>
        ))}
    </div>
  );
}
export function SubTabs({ tabs, value, onChange }: { tabs: TabDef[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="subtabs">
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button key={t.id} className={value === t.id ? "on" : ""} onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        ))}
    </div>
  );
}

/* ───────────── overlays ───────────── */
export function Modal({
  title,
  sub,
  onClose,
  children,
  footer,
  size = "",
}: {
  title: ReactNode;
  sub?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "wide" | "narrow" | "";
}) {
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal ${size}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
      >
        <div className="row top">
          <div style={{ flex: 1 }}>
            <h2>{title}</h2>
            {sub && <div className="muted small">{sub}</div>}
          </div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <I.x />
          </button>
        </div>
        <div className="mt">{children}</div>
        {footer && <div className="foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div
      className="drawer-wrap"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="row">
          <h2 style={{ flex: 1 }}>{title}</h2>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <I.x />
          </button>
        </div>
        <div className="mt">{children}</div>
      </aside>
    </div>
  );
}

/* ───────────── confirm dialog ───────────── */
interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  confirm?: string;
  danger?: boolean;
  input?: { label: string; placeholder?: string; required?: boolean };
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<string | boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ o: ConfirmOpts; resolve: (v: string | boolean) => void } | null>(null);
  const [text, setText] = useState("");
  const ask = useCallback(
    (o: ConfirmOpts) =>
      new Promise<string | boolean>((resolve) => {
        setText("");
        setState({ o, resolve });
      }),
    [],
  );
  const done = (v: string | boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {state && (
        <Modal
          size="narrow"
          title={state.o.title}
          onClose={() => done(false)}
          footer={
            <>
              <Button onClick={() => done(false)}>Cancel</Button>
              <Button
                variant={state.o.danger ? "danger" : "primary"}
                disabled={!!state.o.input?.required && !text.trim()}
                onClick={() => done(state.o.input ? text.trim() : true)}
              >
                {state.o.confirm || "Confirm"}
              </Button>
            </>
          }
        >
          {state.o.body && <div className="soft mb">{state.o.body}</div>}
          {state.o.input && (
            <TextArea
              label={state.o.input.label}
              placeholder={state.o.input.placeholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
          )}
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

/* ───────────── data display ───────────── */
export interface Col<T> {
  key: string;
  head: ReactNode;
  render?: (row: T, i: number) => ReactNode;
  num?: boolean;
  width?: string | number;
}
export function Table<T>({
  rows,
  cols,
  onRow,
  empty,
  compact,
  rowKey,
  selected,
}: {
  rows: T[];
  cols: Col<T>[];
  onRow?: (r: T) => void;
  empty?: ReactNode;
  compact?: boolean;
  rowKey?: (r: T, i: number) => string;
  selected?: (r: T) => boolean;
}) {
  if (!rows.length) return <Empty title={empty || "Nothing here yet"} />;
  return (
    <div className="table-wrap">
      <table className={`table ${compact ? "compact" : ""}`}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={c.num ? "num" : ""} style={{ width: c.width }}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={rowKey ? rowKey(r, i) : i}
              className={`${onRow ? "clickable" : ""} ${selected?.(r) ? "on" : ""}`}
              onClick={onRow ? () => onRow(r) : undefined}
            >
              {cols.map((c) => (
                <td key={c.key} className={c.num ? "num" : ""}>
                  {c.render ? c.render(r, i) : String((r as any)[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {items
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v], i) => (
          <div key={i} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  );
}

export function Stat({
  label,
  value,
  detail,
  kind = "",
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  kind?: "ok" | "warn" | "bad" | "";
}) {
  return (
    <div className={`stat ${kind}`}>
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {detail && <div className="d">{detail}</div>}
    </div>
  );
}

export function Progress({
  value,
  max = 100,
  kind = "",
}: {
  value: number;
  max?: number;
  kind?: "ok" | "warn" | "bad" | "";
}) {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0));
  return (
    <div
      className={`progress ${kind}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

export function BarList({
  items,
  format,
}: {
  items: { name: string; value: number }[];
  format?: (n: number) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="barlist">
      {items.map((it) => (
        <div className="b" key={it.name}>
          <span className="name" title={it.name}>
            {it.name}
          </span>
          <Progress value={it.value} max={max} />
          <span className="val">{format ? format(it.value) : it.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Pager({
  offset,
  limit,
  total,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (o: number) => void;
}) {
  if (total <= limit) return null;
  return (
    <div className="row between mt">
      <span className="muted small">
        {offset + 1}–{Math.min(offset + limit, total)} of {total}
      </span>
      <div className="row">
        <Button size="sm" disabled={offset <= 0} onClick={() => onChange(Math.max(0, offset - limit))}>
          Previous
        </Button>
        <Button size="sm" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function FileTypeBadge({ mime, name }: { mime?: string; name?: string }) {
  const ext = (name || "").split(".").pop()?.toUpperCase() || (mime || "").split("/").pop()?.toUpperCase() || "FILE";
  return <span className="badge mute mono">{ext.slice(0, 5)}</span>;
}
