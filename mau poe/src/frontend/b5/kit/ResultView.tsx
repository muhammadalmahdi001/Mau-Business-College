import { useState } from "react";
import { headline } from "./coerce";
import { scrubCodes } from "./friendly";
const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const fmt = (v: unknown): string =>
  v === null || v === undefined
    ? "—"
    : typeof v === "string"
      ? scrubCodes(v)
      : typeof v === "number" || typeof v === "boolean"
        ? String(v)
        : scrubCodes(JSON.stringify(v));
const isTimeLike = (s: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s);
function Table({ rows }: { rows: Array<Record<string, unknown>> }) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 10);
  const [limit, setLimit] = useState(50);
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Result table, scrollable">
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c} scope="col">
                {scrubCodes(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((r, i) => (
            <tr key={i}>
              {cols.map((c) => (
                <td key={c} title={fmt(r[c])}>
                  {fmt(r[c]).slice(0, 140)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <button type="button" className="link" onClick={() => setLimit(limit + 100)}>
          Show {Math.min(100, rows.length - limit)} more of {rows.length - limit} remaining
        </button>
      )}
    </div>
  );
}
function Node({ k, v, depth }: { k: string; v: unknown; depth: number }) {
  if (Array.isArray(v)) {
    if (v.length && v.every(isPlain))
      return (
        <div className="kv">
          <dt>{scrubCodes(k)}</dt>
          <dd>
            <details open={depth < 1}>
              <summary>
                {v.length} {v.length === 1 ? "entry" : "entries"}
              </summary>
              <Table rows={v as Array<Record<string, unknown>>} />
            </details>
          </dd>
        </div>
      );
    return (
      <div className="kv">
        <dt>{scrubCodes(k)}</dt>
        <dd>{v.length ? v.map(fmt).join(", ") : <span className="muted">none</span>}</dd>
      </div>
    );
  }
  if (isPlain(v))
    return (
      <div className="kv">
        <dt>{scrubCodes(k)}</dt>
        <dd>
          <details open={depth < 1}>
            <summary>Details</summary>
            {Object.keys(v).length ? (
              <dl className="nest">
                {Object.entries(v).map(([kk, vv]) => (
                  <Node key={kk} k={kk} v={vv} depth={depth + 1} />
                ))}
              </dl>
            ) : (
              <p className="muted">Nothing to show.</p>
            )}
          </details>
        </dd>
      </div>
    );
  return (
    <div className="kv">
      <dt>{scrubCodes(k)}</dt>
      <dd>
        {typeof v === "string" && isTimeLike(v) ? (
          <time dateTime={v}>{v.replace("T", " ").replace(/\.\d+Z$/, "Z")}</time>
        ) : (
          fmt(v)
        )}
      </dd>
    </div>
  );
}
/** Renders any service result: a headline verdict when one exists, scalars as a definition list, arrays of records as tables, nested objects collapsible, plus the raw JSON to copy. */
export function ResultView({
  result,
  ms,
  ranAt,
  filename,
}: {
  result: unknown;
  ms: number | null;
  ranAt: string | null;
  filename: string;
}) {
  const h = headline(result);
  const [raw, setRaw] = useState(false);
  const json = scrubCodes(
    JSON.stringify(result, (_k, v) => (v instanceof Uint8Array ? `[${v.length} bytes]` : v), 2),
  );
  const save = () => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="result" aria-label="Result">
      <header>
        {h && <span className={`pill ${h.tone}`}>{h.label}</span>}
        <span className="muted">
          {ms !== null && `${ms} ms`}
          {ranAt && ` · ${ranAt.slice(11, 19)}Z`}
        </span>
        <span className="spacer" />
        <button type="button" className="link" onClick={() => setRaw(!raw)} aria-pressed={raw}>
          {raw ? "Structured view" : "Raw JSON"}
        </button>
        <button type="button" className="link" onClick={save}>
          Download
        </button>
      </header>
      {raw ? (
        <pre className="mono" tabIndex={0}>
          {json}
        </pre>
      ) : isPlain(result) ? (
        Object.keys(result).length ? (
          <dl>
            {Object.entries(result).map(([k, v]) => (
              <Node key={k} k={k} v={v} depth={0} />
            ))}
          </dl>
        ) : (
          <p className="muted">The task ran and returned nothing to show.</p>
        )
      ) : Array.isArray(result) && result.every(isPlain) ? (
        <Table rows={result as Array<Record<string, unknown>>} />
      ) : (
        <pre className="mono">{json}</pre>
      )}
    </section>
  );
}
