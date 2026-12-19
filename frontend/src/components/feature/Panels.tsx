// A48 — the panels a designed feature page is built from. Each one talks to the real API through apiFetch and shows plain language results, never raw JSON by default.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import FormField from "../portal/FormField";
import { PortalSection } from "../portal/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../portal/StateViews";
import DataView from "../workspace/DataView";
import Questionnaire from "./Questionnaire";
import { apiFetch, apiFetchBlob, getRole, openOrDownloadBlob, uploadFileTo } from "../../lib/api";
import EntityPicker, { pickerKind } from "./EntityPicker";
import ValueEditor from "./ValueEditor";
import ListPicker, { listKind } from "./ListPicker"; // A52
import { labelFor } from "../../lib/labels";
import { useConfirm } from "../portal/useConfirm";
import { asRows, cell, humanKey, pickColumns, rowId } from "../../lib/workspace-render";
import {
  buildAct,
  fillPath,
  initialVals,
  needsInput,
  type FAct,
  type FField,
  type FPanel,
  type Vals,
} from "../../lib/feature-kit";

type Row = Record<string, unknown>;
const pickRows = (data: unknown, key?: string): Row[] => {
  const d =
    key && data && !Array.isArray(data) && typeof data === "object" && key in (data as Row)
      ? (data as Row)[key]
      : data;
  return (asRows(d) ??
    (Array.isArray(d) ? (d as unknown[]).map((x) => ({ value: x })) : [])) as Row[];
};

function useGet<T = unknown>(url: string | null, rev: number) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(!!url);
  const load = useCallback(() => {
    if (!url) {
      setBusy(false);
      return () => undefined;
    }
    let live = true;
    setBusy(true);
    setErr("");
    apiFetch<T>(url)
      .then((d) => live && setData(d))
      .catch((e) => live && setErr((e as Error).message || "Could not load this."))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [url]);
  useEffect(() => load(), [load, rev]);
  return { data, err, busy, reload: load };
}

/** A50: id fields people cannot be expected to know by heart (course, programme, unit) become a plain-name list loaded from the same list routes the other portals use. If the list cannot be read (the role has no access, or the call fails) the field stays a text box, so nothing is lost. */
type Opt = { id: string; label: string };
const PICKS: Record<string, { path: string; opts: (d: unknown) => Opt[] }> = {
  courseId: {
    path: "/courses",
    opts: (d) =>
      (Array.isArray(d) ? d : []).map((c: Row) => ({
        id: String(c.id),
        label: String(c.title ?? c.name ?? c.id),
      })),
  },
  programmeId: {
    path: "/programmes",
    opts: (d) =>
      (Array.isArray(d) ? d : []).map((p: Row) => ({
        id: String(p.id),
        label: String(p.name ?? p.title ?? p.id),
      })),
  },
  unitId: {
    path: "/programmes",
    opts: (d) =>
      (Array.isArray(d) ? d : []).flatMap((p: Row) =>
        (Array.isArray(p.units) ? (p.units as Row[]) : []).map((u) => ({
          id: String(u.id),
          label: `${String(u.title ?? u.name ?? u.code ?? u.id)} (${String(p.name ?? "")})`,
        })),
      ),
  },
};
const pickCache = new Map<string, Promise<unknown>>();
function PickInput({
  name,
  p,
  v,
  set,
}: {
  name: string;
  p: Record<string, unknown>;
  v: string;
  set: (n: string, v: string) => void;
}) {
  const cfg = PICKS[name];
  const [opts, setOpts] = useState<Opt[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!pickCache.has(cfg.path))
      pickCache.set(
        cfg.path,
        apiFetch<unknown>(cfg.path).catch(() => {
          pickCache.delete(cfg.path);
          return null;
        }),
      );
    void pickCache.get(cfg.path)!.then((d) => {
      if (live) setOpts(d ? cfg.opts(d) : []);
    });
    return () => {
      live = false;
    };
  }, [cfg]);
  if (!opts?.length)
    return (
      <input
        {...p}
        className="input"
        type="text"
        placeholder={opts === null ? "Loading the list…" : "Paste the ID"}
        value={v}
        onChange={(e) => set(name, e.target.value)}
      />
    );
  return (
    <select {...p} className="input" value={v} onChange={(e) => set(name, e.target.value)}>
      <option value="">Choose…</option>
      {opts.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function FileInput({
  f,
  p,
  v,
  set,
}: {
  f: FField;
  p: Record<string, unknown>;
  v: string;
  set: (v: string) => void;
}) {
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  async function pick(file: File | undefined) {
    if (!file) return;
    setErr("");
    setPct(0);
    try {
      const up = await uploadFileTo(f.uploadTo ?? "/competency/evidence/files", file, setPct);
      set(up.id);
      setName(up.name ?? file.name);
    } catch (e) {
      setErr((e as Error).message || "The file could not be uploaded.");
      set("");
      setName("");
    } finally {
      setPct(null);
    }
  }
  return (
    <div className="space-y-1">
      <input
        {...p}
        type="file"
        accept={f.accept}
        className="block w-full text-sm"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {pct !== null && (
        <div
          className="h-2 w-full bg-cream"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Upload progress"
        >
          <div className="h-2 bg-navy" style={{ width: `${pct}%` }} />
        </div>
      )}
      {v && pct === null && (
        <p role="status" className="text-xs text-green-800">
          Uploaded{name ? `: ${name}` : ""}.
        </p>
      )}
      {err && (
        <p role="alert" className="text-xs text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

export function Fields({
  fields,
  vals,
  set,
  uid,
}: {
  fields: FField[];
  vals: Vals;
  set: (n: string, v: string | boolean) => void;
  uid: string;
}) {
  const staff = (() => {
    const r = getRole();
    return r !== "STUDENT" && r !== "TRAINER";
  })();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `${uid}-${f.name}`;
        const v = vals[f.name];
        const wide = f.kind === "area" || f.kind === "json" || f.kind === "list";
        const fileLike =
          f.kind === "file" || (!f.kind && /^(assetId|mediaAssetId|fileAssetId)$/.test(f.name));
        const pk = !f.kind && !fileLike ? pickerKind(f.name) : null;
        const lk = f.kind === "list" ? listKind(f.name) : null;
        const hint =
          f.hint ??
          (f.kind === "list"
            ? lk
              ? undefined
              : "Add one item per line."
            : f.kind === "json"
              ? "Use the buttons to add fields or items."
              : undefined);
        const expectList = f.kind === "json" && /list|\[/i.test(f.hint ?? "");
        return (
          <div key={f.name} className={wide || fileLike ? "sm:col-span-2" : ""}>
            <FormField id={id} label={labelFor(f.name, f.label)} required={f.req} hint={hint}>
              {(p) =>
                f.kind === "bool" ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      {...p}
                      type="checkbox"
                      checked={!!v}
                      onChange={(e) => set(f.name, e.target.checked)}
                    />{" "}
                    Yes
                  </label>
                ) : f.kind === "select" ? (
                  <select
                    {...p}
                    className="input"
                    value={String(v ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  >
                    <option value="">{f.req ? "Choose…" : "Not set"}</option>
                    {f.options?.map((o) => (
                      <option key={o} value={o}>
                        {humanKey(o)}
                      </option>
                    ))}
                  </select>
                ) : lk ? (
                  <ListPicker
                    kind={lk}
                    p={p as Record<string, unknown>}
                    v={String(v ?? "")}
                    set={(x) => set(f.name, x)}
                    uploadTo={f.uploadTo}
                    accept={f.accept}
                  />
                ) : fileLike ? (
                  <FileInput
                    f={f}
                    p={p as Record<string, unknown>}
                    v={String(v ?? "")}
                    set={(x) => set(f.name, x)}
                  />
                ) : f.kind === "json" ? (
                  <ValueEditor
                    id={id}
                    text={String(v ?? "")}
                    onText={(t) => set(f.name, t)}
                    expectList={expectList}
                    allowRaw={staff}
                  />
                ) : pk ? (
                  <EntityPicker
                    kind={pk}
                    p={p as Record<string, unknown>}
                    v={String(v ?? "")}
                    set={(x) => set(f.name, x)}
                  />
                ) : !f.kind && PICKS[f.name] ? (
                  <PickInput
                    name={f.name}
                    p={p as Record<string, unknown>}
                    v={String(v ?? "")}
                    set={set}
                  />
                ) : wide ? (
                  <textarea
                    {...p}
                    rows={f.kind === "area" ? 5 : 3}
                    className="input"
                    value={String(v ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                ) : (
                  <input
                    {...p}
                    className="input"
                    type={
                      f.kind === "number"
                        ? "number"
                        : f.kind === "datetime"
                          ? "datetime-local"
                          : "text"
                    }
                    step={f.kind === "number" ? "any" : undefined}
                    value={String(v ?? "")}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                )
              }
            </FormField>
          </div>
        );
      })}
    </div>
  );
}

/** Runs one action. With a row, its `{key}` placeholders and `fromRow` body fields come from that row. */
export function ActForm({
  act,
  row,
  onDone,
  autorun,
}: {
  act: FAct;
  row?: Row;
  onDone?: (d: unknown) => void;
  autorun?: boolean;
}) {
  const uid = useId();
  const [vals, setVals] = useState<Vals>(initialVals(act.fields));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<unknown>(undefined);
  const [note, setNote] = useState("");
  const [confirm, confirmDialog] = useConfirm();
  const set = (n: string, v: string | boolean) => setVals((p) => ({ ...p, [n]: v }));
  const run = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      setErr("");
      setNote("");
      setOut(undefined);
      if (
        act.confirm &&
        !(await confirm({ title: act.confirm, confirmLabel: act.label, danger: act.danger }))
      )
        return;
      setBusy(true);
      try {
        const { url, init } = buildAct(act, row, vals);
        if (act.blob) {
          const b = await apiFetchBlob(url);
          openOrDownloadBlob(b.blob, b.filename);
          setNote("Your download has started.");
          return;
        }
        const d = await apiFetch<unknown>(url, init);
        setOut(d);
        setNote(act.method === "GET" ? "" : (act.done ?? "Done."));
        onDone?.(d);
      } catch (x) {
        setErr((x as Error).message || "Something went wrong. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [act, row, vals, onDone, confirm],
  );
  useEffect(() => {
    if (autorun) void run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [autorun]);
  const fields = (act.fields ?? []).filter(
    (f) => !(row && new RegExp(`\\{${f.name}\\}`).test(act.path)),
  );
  return (
    <form onSubmit={run} className="space-y-3" aria-label={act.label}>
      {confirmDialog}
      {fields.length > 0 && <Fields fields={fields} vals={vals} set={set} uid={uid} />}
      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={busy}
          className={
            act.danger
              ? "btn-secondary border-red-700 text-red-800 disabled:opacity-50"
              : "btn-primary disabled:opacity-50"
          }
        >
          {busy ? "Working…" : act.label}
        </button>
        {note && (
          <span role="status" className="text-sm text-green-800">
            {note}
          </span>
        )}
      </div>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {out !== undefined && out !== null && act.questionnaire && (
        <Questionnaire form={out} submitPath={fillPath(act.questionnaire.submit, row, vals).path} />
      )}
      {out !== undefined &&
        out !== null &&
        !act.questionnaire &&
        (act.method === "GET" || act.show) && (
          <div className="border-t border-line pt-3">
            <DataView data={out} />
          </div>
        )}
    </form>
  );
}

function Table({
  rows,
  cols,
  actions,
  onOpen,
  rev,
  onChanged,
}: {
  rows: Row[];
  cols?: [string, string][];
  actions?: FAct[];
  onOpen?: (r: Row) => void;
  rev: number;
  onChanged: () => void;
}) {
  const keys = cols ? cols.map((c) => c[0]) : pickColumns(rows);
  const [picked, setPicked] = useState<Row | null>(null);
  const [limit, setLimit] = useState(25);
  useEffect(() => setPicked(null), [rev]);
  const label = (k: string) => cols?.find((c) => c[0] === k)?.[1] ?? humanKey(k);
  return (
    <div>
      <ul className="space-y-2 md:hidden" aria-label="Records">
        {rows.slice(0, limit).map((r, i) => (
          <li
            key={rowId(r) ?? i}
            className={`border p-3 text-sm ${picked === r ? "border-navy bg-cream" : "border-line bg-white"}`}
          >
            <dl className="space-y-1">
              {keys.slice(0, 6).map((k) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-xs text-ink/55">{label(k)}</dt>
                  <dd className="min-w-0 break-words text-right">{cell(r[k])}</dd>
                </div>
              ))}
            </dl>
            {(actions?.length || onOpen) && (
              <button
                type="button"
                className="mt-2 min-h-[44px] text-navy underline"
                onClick={() => {
                  setPicked(picked === r ? null : r);
                  onOpen?.(r);
                }}
              >
                {picked === r ? "Close" : "Manage"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto border border-line md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-cream text-xs uppercase tracking-wide text-ink/60">
            <tr>
              {keys.map((k) => (
                <th key={k} scope="col" className="px-3 py-2 font-medium">
                  {label(k)}
                </th>
              ))}
              {(actions?.length || onOpen) && (
                <th className="px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.slice(0, limit).map((r, i) => (
              <tr key={rowId(r) ?? i} className={picked === r ? "bg-cream" : "hover:bg-cream/50"}>
                {keys.map((k) => (
                  <td key={k} className="px-3 py-2 align-top">
                    {cell(r[k])}
                  </td>
                ))}
                {(actions?.length || onOpen) && (
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      className="text-navy underline"
                      onClick={() => {
                        setPicked(picked === r ? null : r);
                        onOpen?.(r);
                      }}
                    >
                      {picked === r ? "Close" : "Manage"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-ink/55">
        Showing {Math.min(limit, rows.length)} of {rows.length}.
        {rows.length > limit && (
          <button
            type="button"
            className="ml-2 text-navy underline"
            onClick={() => setLimit(limit + 25)}
          >
            Show more
          </button>
        )}
      </p>
      {picked && actions && (
        <div
          className="mt-3 space-y-4 border border-navy/30 bg-white p-4"
          role="region"
          aria-label="Selected record"
        >
          <h4 className="font-display text-base">
            {String(picked.title ?? picked.name ?? picked.slug ?? picked.code ?? "Selected record")}
          </h4>
          {actions
            .filter((a) => !a.when || a.when(picked))
            .map((a) => (
              <details
                key={a.label + a.path}
                className="border-t border-line pt-2"
                open={!a.fields?.length}
              >
                <summary className="cursor-pointer text-sm font-medium text-navy">
                  {a.label}
                </summary>
                <div className="mt-2">
                  <ActForm act={a} row={picked} onDone={onChanged} />
                </div>
              </details>
            ))}
        </div>
      )}
    </div>
  );
}

function RecordsPanel({
  p,
  rev,
  bump,
}: {
  p: Extract<FPanel, { t: "records" }>;
  rev: number;
  bump: () => void;
}) {
  const uid = useId();
  const [vals, setVals] = useState<Vals>(initialVals(p.query));
  const [applied, setApplied] = useState<Vals>(initialVals(p.query));
  const qs = (p.query ?? [])
    .map((f) =>
      applied[f.name]
        ? `${encodeURIComponent(f.name)}=${encodeURIComponent(String(applied[f.name]))}`
        : "",
    )
    .filter(Boolean)
    .join("&");
  const missing = (p.query ?? []).some((f) => f.req && !applied[f.name]);
  const { data, err, busy, reload } = useGet(
    missing
      ? null
      : p.path.replace(/^\/api/, "") + (qs ? (p.path.includes("?") ? "&" : "?") + qs : ""),
    rev,
  );
  const rows = data ? pickRows(data, p.pick) : [];
  const [detail, setDetail] = useState<unknown>(undefined);
  return (
    <PortalSection
      title={p.title}
      action={
        <button type="button" className="text-sm text-navy underline" onClick={reload}>
          Refresh
        </button>
      }
    >
      {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
      {p.query && p.query.length > 0 && (
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(vals);
          }}
        >
          <div className="min-w-[14rem] flex-1">
            <Fields
              fields={p.query}
              vals={vals}
              set={(n, v) => setVals((s) => ({ ...s, [n]: v }))}
              uid={uid}
            />
          </div>
          <button className="btn-secondary">Apply</button>
        </form>
      )}
      {busy && <LoadingState />}
      {err && <ErrorState message={err} onRetry={reload} />}
      {!busy && !err && missing && (
        <p className="text-sm text-ink/60">Fill in the required filter above to load this list.</p>
      )}
      {!busy &&
        !err &&
        !missing &&
        data !== null &&
        (rows.length ? (
          <Table rows={rows} cols={p.cols} actions={p.rowActions} rev={rev} onChanged={bump} />
        ) : data &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          Object.keys(data as Row).length > 0 &&
          (p.pick ? Object.keys(data as Row).length > 1 : true) ? (
          <DataView data={data} />
        ) : (
          <EmptyState title={p.empty ?? "Nothing here yet"} />
        ))}
      {p.open && (
        <div className="mt-4 border-t border-line pt-3">
          <h4 className="mb-2 text-sm font-medium">{p.open.label}</h4>
          <ActForm act={p.open} onDone={setDetail} />
          {detail !== undefined && p.open.method !== "GET" && <DataView data={detail} />}
        </div>
      )}
      {p.create && (
        <details className="mt-4 border-t border-line pt-3">
          <summary className="cursor-pointer text-sm font-medium text-navy">
            {p.create.label}
          </summary>
          <div className="mt-3">
            <ActForm act={p.create} onDone={bump} />
          </div>
        </details>
      )}
    </PortalSection>
  );
}

type Article = {
  title: string;
  summary?: string;
  body?: string;
  steps: string[];
  progress?: { stepsDone: number[]; pct: number; next: number | null; completedAt?: string | null };
  transcript?: string;
  mediaUrl?: string;
};
function GuidePanel({
  p,
  rev,
  bump,
}: {
  p: Extract<FPanel, { t: "guide" }>;
  rev: number;
  bump: () => void;
}) {
  const { data, err, busy, reload } = useGet<Article>(p.path.replace(/^\/api/, ""), rev);
  const [stats, setStats] = useState<unknown>(undefined);
  const [msg, setMsg] = useState("");
  async function tick(i: number, done: boolean) {
    if (!p.stepPath) return;
    setMsg("");
    try {
      await apiFetch(p.stepPath.replace(/^\/api/, ""), {
        method: "POST",
        body: JSON.stringify({ index: i, done }),
      });
      reload();
      bump();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function ack() {
    if (!p.ackPath) return;
    try {
      await apiFetch(p.ackPath.replace(/^\/api/, ""), { method: "POST", body: "{}" });
      setMsg("Marked as read.");
      reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function loadStats() {
    if (!p.statsPath) return;
    try {
      setStats(await apiFetch(p.statsPath.replace(/^\/api/, "")));
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  const done = new Set(data?.progress?.stepsDone ?? []);
  return (
    <PortalSection
      title={data?.title ?? p.title}
      action={
        data?.progress && <span className="text-sm text-ink/60">{data.progress.pct}% complete</span>
      }
    >
      {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
      {busy && <LoadingState />}
      {err && <ErrorState message={err} onRetry={reload} />}
      {data && (
        <div className="space-y-4">
          {data.summary && <p className="text-sm font-medium">{data.summary}</p>}
          {data.progress && (
            <div
              className="h-2 w-full bg-cream"
              role="progressbar"
              aria-valuenow={data.progress.pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progress"
            >
              <div className="h-2 bg-navy" style={{ width: `${data.progress.pct}%` }} />
            </div>
          )}
          {data.body && (
            <div className="whitespace-pre-wrap text-sm leading-relaxed">{data.body}</div>
          )}
          {data.steps?.length > 0 && (
            <ol className="space-y-2">
              {data.steps.map((s, i) => (
                <li
                  key={i}
                  className={`flex items-start gap-3 border p-3 text-sm ${data.progress?.next === i ? "border-navy bg-cream/60" : "border-line"}`}
                >
                  <input
                    id={`st-${i}`}
                    type="checkbox"
                    className="mt-1"
                    checked={done.has(i)}
                    onChange={(e) => void tick(i, e.target.checked)}
                  />
                  <label htmlFor={`st-${i}`}>
                    <span className="mr-2 text-ink/50">Step {i + 1}.</span>
                    {s}
                    {data.progress?.next === i && (
                      <span className="ml-2 text-xs text-navy">Next</span>
                    )}
                  </label>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-3">
            {p.ackPath && !data.steps?.length && (
              <button type="button" className="btn-primary" onClick={() => void ack()}>
                I have read this
              </button>
            )}
            {p.statsPath && (
              <button type="button" className="btn-secondary" onClick={() => void loadStats()}>
                Completion across the college
              </button>
            )}
          </div>
          {msg && (
            <p role="status" className="text-sm text-ink/70">
              {msg}
            </p>
          )}
          {stats !== undefined && <DataView data={stats} />}
        </div>
      )}
    </PortalSection>
  );
}

type CItem = {
  key: string;
  title: string;
  detail?: string;
  required?: boolean;
  done: boolean;
  helpSlug?: string;
};
type CView = {
  items: CItem[];
  pct: number;
  done: number;
  total: number;
  requiredDone: number;
  requiredTotal: number;
  completedAt?: string | null;
};
function ChecklistPanel({
  p,
  rev,
  bump,
}: {
  p: Extract<FPanel, { t: "checklist" }>;
  rev: number;
  bump: () => void;
}) {
  const { data, err, busy, reload } = useGet<CView | null>(p.path.replace(/^\/api/, ""), rev);
  const [msg, setMsg] = useState("");
  async function start() {
    try {
      await apiFetch(p.startPath.replace(/^\/api/, ""), { method: "POST", body: "{}" });
      reload();
      bump();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function tick(key: string, done: boolean) {
    try {
      await apiFetch(p.tickPath.replace(/^\/api/, ""), {
        method: "POST",
        body: JSON.stringify({ key, done }),
      });
      reload();
      bump();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <PortalSection title={p.title}>
      {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
      {busy && <LoadingState />}
      {err && <ErrorState message={err} onRetry={reload} />}
      {!busy && !err && !data && (
        <EmptyState
          title="You have not started this checklist"
          action={
            <button type="button" className="btn-primary" onClick={() => void start()}>
              Start the checklist
            </button>
          }
        />
      )}
      {data && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span>
              {data.done} of {data.total} done · {data.requiredDone} of {data.requiredTotal}{" "}
              required
            </span>
            <span className="text-ink/60">{data.completedAt ? "Completed" : `${data.pct}%`}</span>
          </div>
          <div
            className="h-2 w-full bg-cream"
            role="progressbar"
            aria-valuenow={data.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Checklist progress"
          >
            <div className="h-2 bg-navy" style={{ width: `${data.pct}%` }} />
          </div>
          <ul className="divide-y divide-line border border-line">
            {data.items.map((i) => (
              <li key={i.key} className="flex items-start gap-3 p-3 text-sm">
                <input
                  id={`ck-${i.key}`}
                  type="checkbox"
                  className="mt-1"
                  checked={i.done}
                  onChange={(e) => void tick(i.key, e.target.checked)}
                />
                <label htmlFor={`ck-${i.key}`}>
                  <span className="font-medium">{i.title}</span>
                  {i.required && <span className="ml-2 text-xs text-red-800">Required</span>}
                  {i.detail && <span className="block text-ink/65">{i.detail}</span>}
                </label>
              </li>
            ))}
          </ul>
          {msg && (
            <p role="alert" className="text-sm text-red-700">
              {msg}
            </p>
          )}
        </div>
      )}
    </PortalSection>
  );
}

function FactsPanel({ p, rev }: { p: Extract<FPanel, { t: "facts" }>; rev: number }) {
  const uid = useId();
  const [vals, setVals] = useState<Vals>(initialVals(p.query));
  const [applied, setApplied] = useState<Vals>(initialVals(p.query));
  const qs = (p.query ?? [])
    .map((f) =>
      applied[f.name]
        ? `${encodeURIComponent(f.name)}=${encodeURIComponent(String(applied[f.name]))}`
        : "",
    )
    .filter(Boolean)
    .join("&");
  const missing = (p.query ?? []).some((f) => f.req && !applied[f.name]);
  const { data, err, busy, reload } = useGet(
    missing
      ? null
      : p.path.replace(/^\/api/, "") + (qs ? (p.path.includes("?") ? "&" : "?") + qs : ""),
    rev,
  );
  return (
    <PortalSection
      title={p.title}
      action={
        <button type="button" className="text-sm text-navy underline" onClick={reload}>
          Refresh
        </button>
      }
    >
      {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
      {p.query && p.query.length > 0 && (
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(vals);
          }}
        >
          <div className="min-w-[14rem] flex-1">
            <Fields
              fields={p.query}
              vals={vals}
              set={(n, v) => setVals((s) => ({ ...s, [n]: v }))}
              uid={uid}
            />
          </div>
          <button className="btn-secondary">Show</button>
        </form>
      )}
      {busy && <LoadingState />}
      {err && <ErrorState message={err} onRetry={reload} />}
      {!busy && !err && missing && (
        <p className="text-sm text-ink/60">Fill in the filter above to see this.</p>
      )}
      {!busy && !err && !missing && <DataView data={data} />}
    </PortalSection>
  );
}

function StatsPanel({ p, rev }: { p: Extract<FPanel, { t: "stats" }>; rev: number }) {
  const { data, err, busy } = useGet<Row>(p.path.replace(/^\/api/, ""), rev);
  const entries: [string, string][] =
    p.keys ??
    Object.entries(data ?? {})
      .filter(([, v]) => typeof v === "number" || typeof v === "string")
      .slice(0, 8)
      .map(([k]) => [k, humanKey(k)]);
  return (
    <PortalSection title={p.title}>
      {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
      {busy && <LoadingState />}
      {err && <ErrorState message={err} />}
      {data && (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {entries.map(([k, l]) => (
              <div key={k} className="border border-line p-3">
                <dt className="text-xs text-ink/55">{l}</dt>
                <dd className="mt-1 font-display text-2xl">{cell(data[k])}</dd>
              </div>
            ))}
          </dl>
          {asRows(data) && (
            <div className="mt-4">
              <DataView data={data} />
            </div>
          )}
        </>
      )}
    </PortalSection>
  );
}

export default function Panel({
  p,
  rev,
  bump,
}: {
  p: FPanel;
  rev: number;
  bump: () => void;
}): ReactNode {
  switch (p.t) {
    case "records":
      return <RecordsPanel p={p} rev={rev} bump={bump} />;
    case "guide":
      return <GuidePanel p={p} rev={rev} bump={bump} />;
    case "checklist":
      return <ChecklistPanel p={p} rev={rev} bump={bump} />;
    case "facts":
      return <FactsPanel p={p} rev={rev} />;
    case "stats":
      return <StatsPanel p={p} rev={rev} />;
    case "form":
      return (
        <PortalSection title={p.title}>
          {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
          <ActForm
            act={p.act}
            onDone={bump}
            autorun={p.act.method === "GET" && !needsInput(p.act)}
          />
        </PortalSection>
      );
    case "run":
      return (
        <PortalSection title={p.title}>
          {p.hint && <p className="mb-3 text-sm text-ink/70">{p.hint}</p>}
          <ActForm act={{ ...p.act, show: p.act.show ?? "facts" }} onDone={bump} />
        </PortalSection>
      );
  }
}
