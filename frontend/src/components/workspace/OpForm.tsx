// A47 — one typed form for one catalogue operation: the right control per field (choice list for enums, date picker, switch, number box, JSON box), checks before sending, a plain result.
import { useId, useState } from "react";
import FormField from "../portal/FormField";
import { apiFetch, apiFetchBlob, openOrDownloadBlob } from "../../lib/api";
import { buildRequest, summarise, type Vals } from "../../lib/workspace-render";
import type { WOp } from "../../lib/workspace-types";
import DataView from "./DataView";

export default function OpForm({
  op,
  rowId,
  submitLabel,
  onDone,
  compact,
}: {
  op: WOp;
  rowId?: string;
  submitLabel?: string;
  onDone?: (data: unknown) => void;
  compact?: boolean;
}) {
  const uid = useId();
  const [vals, setVals] = useState<Vals>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ data: unknown; note: string } | null>(null);
  const fields = op.f.filter((f) => !(f.at === "path" && rowId));
  const set = (n: string, v: string | boolean) => setVals((p) => ({ ...p, [n]: v }));
  async function run(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setOut(null);
    setBusy(true);
    try {
      const { url, init } = buildRequest(op, vals, rowId);
      if (op.bin) {
        const b = await apiFetchBlob(url);
        openOrDownloadBlob(b.blob, b.filename);
        setOut({ data: null, note: "Your download has started." });
        return;
      }
      const data = await apiFetch<unknown>(url, init);
      setOut({ data, note: op.m === "GET" ? "" : summarise(data) });
      onDone?.(data);
    } catch (x) {
      setErr((x as Error).message || "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const verb =
    submitLabel ??
    (op.m === "GET"
      ? op.bin
        ? "Download"
        : "Show"
      : op.m === "DELETE"
        ? "Remove"
        : op.m === "PUT"
          ? "Save changes"
          : "Submit");
  return (
    <form onSubmit={run} className={compact ? "space-y-2" : "space-y-3"} aria-label={op.l}>
      {fields.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => {
            const id = `${uid}-${f.name}`;
            const v = vals[f.name];
            const wide = f.kind === "area" || f.kind === "json";
            return (
              <div key={f.name} className={wide ? "sm:col-span-2" : ""}>
                <FormField
                  id={id}
                  label={f.label}
                  required={f.req}
                  hint={
                    f.kind === "json"
                      ? 'Enter as JSON, for example {"key": "value"} or [1, 2].'
                      : f.kind === "datetime"
                        ? "Local date and time."
                        : undefined
                  }
                >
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
                    ) : f.kind === "enum" ? (
                      <select
                        {...p}
                        className="input"
                        value={String(v ?? "")}
                        onChange={(e) => set(f.name, e.target.value)}
                      >
                        <option value="">{f.req ? "Choose…" : "Not set"}</option>
                        {f.options?.map((o) => (
                          <option key={o} value={o}>
                            {o.replace(/[_-]/g, " ")}
                          </option>
                        ))}
                      </select>
                    ) : wide ? (
                      <textarea
                        {...p}
                        rows={f.kind === "json" ? 5 : 6}
                        className={`input ${f.kind === "json" ? "font-mono text-xs" : ""}`}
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
      )}
      <div className="flex items-center gap-3">
        <button
          disabled={busy}
          className={
            op.m === "DELETE"
              ? "btn-secondary border-red-700 text-red-800 disabled:opacity-50"
              : "btn-primary disabled:opacity-50"
          }
        >
          {busy ? "Working…" : verb}
        </button>
        {out?.note && (
          <span role="status" className="text-sm text-green-800">
            {out.note}
          </span>
        )}
      </div>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {out && out.data !== null && out.data !== undefined && op.m === "GET" && (
        <div className="border-t border-line pt-3">
          <DataView data={out.data} />
        </div>
      )}
      {out &&
        out.data !== null &&
        out.data !== undefined &&
        op.m !== "GET" &&
        typeof out.data === "object" && (
          <details className="text-sm">
            <summary className="cursor-pointer text-navy">See the result</summary>
            <div className="mt-2">
              <DataView data={out.data} />
            </div>
          </details>
        )}
    </form>
  );
}
