// B10 — small shared pieces for the B10 desks: a plain table, a stat strip, flags, and a CSV download.
import type { ReactNode } from "react";
import { Pill } from "../b9/b9ui";

export type Col<T> = { head: string; cell: (r: T) => ReactNode };
export function Tbl<T>({
  caption,
  cols,
  rows,
  empty,
}: {
  caption: string;
  cols: Col<T>[];
  rows: T[];
  empty: string;
}) {
  if (!rows.length)
    return <p className="border border-line bg-white p-3 text-sm text-ink/70">{empty}</p>;
  return (
    <div className="overflow-x-auto border border-line bg-white">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-ink/5">
          <tr>
            {cols.map((c) => (
              <th key={c.head} scope="col" className="px-3 py-2 font-medium">
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line align-top">
              {cols.map((c) => (
                <td key={c.head} className="px-3 py-2">
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Stats({
  items,
}: {
  items: { label: string; value: string | number; tone?: "ok" | "warn" | "danger" }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((x) => (
        <div key={x.label} className="border border-line bg-white p-3">
          <dt className="text-xs text-ink/65">{x.label}</dt>
          <dd
            className={`text-xl font-semibold ${x.tone === "danger" ? "text-red-800" : x.tone === "warn" ? "text-ink" : ""}`}
          >
            {x.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export const Flags = ({ flags }: { flags: string[] }) =>
  flags.length ? (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <Pill key={f} text={f} tone="warn" />
      ))}
    </span>
  ) : (
    <Pill text="OK" tone="ok" />
  );
export const pctTone = (n: number): "ok" | "warn" | "danger" =>
  n >= 75 ? "ok" : n >= 50 ? "warn" : "danger";

/** Save a CSV string the server produced as a file. */
export function saveCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
