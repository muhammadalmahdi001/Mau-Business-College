// A47 — shows an API reply the way a person reads it: a list becomes a table whose rows open into a record with its actions, an object becomes a fact sheet, a number or text stays plain.
import { useState, type ReactNode } from "react";
import {
  asRows,
  cell,
  humanKey,
  pickColumns,
  rowId,
  splitObject,
} from "../../lib/workspace-render";

function Facts({ o }: { o: Record<string, unknown> }) {
  const { facts, nested } = splitObject(o);
  return (
    <div className="space-y-4">
      {facts.length > 0 && (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k} className="border-b border-line/60 pb-1">
              <dt className="text-xs text-ink/55">{humanKey(k)}</dt>
              <dd className="text-sm break-words">{cell(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {nested.map(([k, v]) => (
        <div key={k}>
          <h4 className="text-xs font-medium uppercase tracking-wide text-ink/55">{humanKey(k)}</h4>
          <Nested v={v} />
        </div>
      ))}
    </div>
  );
}
function Nested({ v }: { v: unknown }) {
  const rows = asRows(v);
  if (rows) return <RowTable rows={rows} />;
  if (Array.isArray(v))
    return (
      <ul className="mt-1 list-disc pl-5 text-sm">
        {v.map((x, i) => (
          <li key={i}>{typeof x === "object" ? JSON.stringify(x) : String(x)}</li>
        ))}
      </ul>
    );
  if (v && typeof v === "object")
    return (
      <div className="mt-1 border border-line bg-cream/40 p-3">
        <Facts o={v as Record<string, unknown>} />
      </div>
    );
  return <p className="text-sm">{cell(v)}</p>;
}
function RowTable({
  rows,
  onPick,
  picked,
}: {
  rows: Record<string, unknown>[];
  onPick?: (r: Record<string, unknown>) => void;
  picked?: Record<string, unknown> | null;
}) {
  const cols = pickColumns(rows);
  const [limit, setLimit] = useState(25);
  if (!cols.length) return <p className="text-sm text-ink/60">{rows.length} records.</p>;
  return (
    <div>
      <div className="overflow-x-auto border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-cream text-xs uppercase tracking-wide text-ink/60">
            <tr>
              {cols.map((c) => (
                <th key={c} scope="col" className="px-3 py-2 font-medium">
                  {humanKey(c)}
                </th>
              ))}
              {onPick && (
                <th className="px-3 py-2">
                  <span className="sr-only">Open</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.slice(0, limit).map((r, i) => (
              <tr key={rowId(r) ?? i} className={picked === r ? "bg-cream" : "hover:bg-cream/50"}>
                {cols.map((c) => (
                  <td key={c} className="px-3 py-2 align-top">
                    {cell(r[c])}
                  </td>
                ))}
                {onPick && (
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => onPick(r)} className="text-navy underline">
                      Open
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
            onClick={() => setLimit(limit + 50)}
          >
            Show more
          </button>
        )}
      </p>
    </div>
  );
}

export type DataViewProps = {
  data: unknown;
  renderRowActions?: (row: Record<string, unknown>) => ReactNode;
  emptyText?: string;
};
export default function DataView({
  data,
  renderRowActions,
  emptyText = "Nothing here yet.",
}: DataViewProps) {
  const [picked, setPicked] = useState<Record<string, unknown> | null>(null);
  if (data === null || data === undefined || data === "")
    return <p className="text-sm text-ink/60">{emptyText}</p>;
  const rows = asRows(data);
  if (Array.isArray(data) && !data.length)
    return <p className="text-sm text-ink/60">{emptyText}</p>;
  if (rows) {
    const wrapper = !Array.isArray(data) ? splitObject(data as Record<string, unknown>).facts : [];
    return (
      <div className="space-y-3">
        {wrapper.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {wrapper.map(([k, v]) => (
              <div key={k}>
                <dt className="inline text-ink/55">{humanKey(k)}: </dt>
                <dd className="inline">{cell(v)}</dd>
              </div>
            ))}
          </dl>
        )}
        <RowTable rows={rows} picked={picked} onPick={setPicked} />
        {picked && (
          <div
            className="border border-navy/30 bg-white p-4"
            role="region"
            aria-label="Selected record"
          >
            <div className="mb-3 flex items-center justify-between">
              <h4 className="font-display text-base">Record</h4>
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setPicked(null)}
              >
                Close
              </button>
            </div>
            <Facts o={picked} />
            {renderRowActions && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                {renderRowActions(picked)}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
  if (Array.isArray(data)) return <Nested v={data} />;
  if (typeof data === "object") return <Facts o={data as Record<string, unknown>} />;
  return <p className="whitespace-pre-wrap text-sm">{cell(data)}</p>;
}
