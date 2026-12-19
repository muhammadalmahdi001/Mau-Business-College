// A33 — one console for service-backed operations: each action is a form that calls one API endpoint and shows the answer. Configs live in lib/ops-configs/*.ts (checked against openapi.json by scripts/check-ops-configs.py).
import { useState } from "react";
import { PortalSection } from "./Primitives";
import { apiFetch } from "../../lib/api";

export type OpsField = {
  name: string;
  label: string;
  type?:
    | "text"
    | "number"
    | "datetime"
    | "date"
    | "checkbox"
    | "textarea"
    | "select"
    | "list"
    | "json";
  options?: string[];
  optional?: boolean;
  hint?: string;
};
export type OpsAction = {
  label: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  fields?: OpsField[];
  help?: string;
};
export type OpsSection = { title: string; code: string; actions: OpsAction[] };
export type OpsConfig = { base: string; sections: OpsSection[] };

const isoOf = (v: string, type?: string) =>
  type === "date" ? new Date(`${v}T00:00:00Z`).toISOString() : new Date(v).toISOString();
function build(a: OpsAction, vals: Record<string, string | boolean>) {
  let path = a.path;
  const body: Record<string, unknown> = {};
  const query: string[] = [];
  for (const f of a.fields ?? []) {
    const raw = vals[f.name];
    const has = raw !== undefined && raw !== "" && raw !== false;
    if (path.includes(`:${f.name}`)) {
      path = path.replace(`:${f.name}`, encodeURIComponent(String(raw ?? "")));
      continue;
    }
    if (!has && f.type !== "checkbox") continue;
    const v =
      f.type === "json"
        ? JSON.parse(String(raw))
        : f.type === "list"
          ? String(raw)
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean)
          : f.type === "number"
            ? Number(raw)
            : f.type === "checkbox"
              ? Boolean(raw)
              : f.type === "datetime" || f.type === "date"
                ? isoOf(String(raw), f.type)
                : String(raw);
    if (a.method === "GET") query.push(`${f.name}=${encodeURIComponent(String(v))}`);
    else body[f.name] = v;
  }
  return { path: path + (query.length ? `?${query.join("&")}` : ""), body };
}
function ActionForm({ base, a }: { base: string; a: OpsAction }) {
  const [vals, setVals] = useState<Record<string, string | boolean>>({});
  const [out, setOut] = useState<unknown>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const missing = (a.fields ?? []).filter(
    (f) =>
      !f.optional && f.type !== "checkbox" && (vals[f.name] === undefined || vals[f.name] === ""),
  );
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { path, body } = build(a, vals); // json fields throw a readable error below if malformed
      setOut(
        await apiFetch<unknown>(
          `${base}${path}`,
          a.method === "GET" ? {} : { method: a.method, body: JSON.stringify(body) },
        ),
      );
    } catch (e) {
      setOut(null);
      setErr(
        e instanceof SyntaxError
          ? "One of the boxes is not valid JSON (check commas and quotes)."
          : e instanceof Error
            ? e.message
            : "That did not work.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded border border-slate-200 p-2 text-sm">
      <summary className="cursor-pointer font-medium">{a.label}</summary>
      {a.help && <p className="mt-1 text-xs text-slate-600">{a.help}</p>}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {(a.fields ?? []).map((f) => (
          <label
            key={f.name}
            className={f.type === "textarea" || f.type === "json" ? "sm:col-span-2" : ""}
          >
            {f.label}
            {f.optional ? " (optional)" : ""}
            {f.type === "select" ? (
              <select
                className="input"
                value={String(vals[f.name] ?? "")}
                onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}
              >
                <option value="">Choose…</option>
                {(f.options ?? []).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : f.type === "textarea" || f.type === "json" ? (
              <textarea
                className="input"
                rows={3}
                value={String(vals[f.name] ?? "")}
                onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}
              />
            ) : f.type === "checkbox" ? (
              <input
                type="checkbox"
                className="ml-2"
                checked={Boolean(vals[f.name])}
                onChange={(e) => setVals({ ...vals, [f.name]: e.target.checked })}
              />
            ) : (
              <input
                className="input"
                type={
                  f.type === "datetime"
                    ? "datetime-local"
                    : f.type === "date"
                      ? "date"
                      : f.type === "number"
                        ? "number"
                        : "text"
                }
                value={String(vals[f.name] ?? "")}
                onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}
              />
            )}
            {f.hint && <span className="block text-xs text-slate-500">{f.hint}</span>}
          </label>
        ))}
      </div>
      <button
        className="btn-primary mt-2"
        disabled={busy || missing.length > 0}
        onClick={() => void run()}
      >
        {busy ? "Working…" : a.method === "GET" ? "Show" : "Do it"}
      </button>
      {err && (
        <p role="alert" className="mt-2 text-red-700">
          {err}
        </p>
      )}
      {out !== null && (
        <pre className="mt-2 max-h-72 overflow-auto rounded bg-slate-50 p-2 text-xs">
          {JSON.stringify(out, null, 2)}
        </pre>
      )}
    </details>
  );
}
export default function OpsConsole({ config }: { config: OpsConfig }) {
  return (
    <>
      {config.sections.map((s) => (
        <PortalSection key={s.code + s.title} title={`${s.title} · ${s.code}`}>
          <div className="space-y-2">
            {s.actions.map((a) => (
              <ActionForm key={a.label} base={config.base} a={a} />
            ))}
          </div>
        </PortalSection>
      ))}
    </>
  );
}
