// A62 DEV — small pieces shared by the developer desk: a table download, and a panel that reads one report and shows it.
import { useState, type ReactNode } from "react";
import { openOrDownloadBlob } from "../../../lib/api";
import { Loaded, useGet } from "../ui51";
import { Segmented } from "../ui57";
import { Go } from "../ui59";
import { ResultView, Section } from "../ui62";

export type Fmt = "csv" | "json" | "md";
export const FORMATS = [
  { id: "csv" as const, label: "Spreadsheet (CSV)" },
  { id: "json" as const, label: "Data (JSON)" },
  { id: "md" as const, label: "Text (Markdown)" },
];

/** Runs a download and reports what happened. */
export function useDownload() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const run = async (
    fetcher: () => Promise<{ blob: Blob; filename?: string | null }>,
    fallback: string,
  ) => {
    setBusy(true);
    setErr("");
    setOk("");
    try {
      const f = await fetcher();
      openOrDownloadBlob(f.blob, f.filename ?? fallback);
      setOk("Downloaded.");
    } catch (e) {
      setErr((e as Error).message || "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  const note = (
    <>
      {ok && (
        <p role="status" className="text-sm text-forest">
          {ok}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </>
  );
  return { busy, run, note };
}

export function FormatPick({ value, onChange }: { value: Fmt; onChange: (f: Fmt) => void }) {
  return <Segmented name="File type" value={value} onChange={onChange} options={FORMATS} />;
}

/** One report read from the server, shown as tables and facts, with a refresh. */
export function Report({
  title,
  note,
  path,
  deps = [],
  skip,
  extra,
  max,
}: {
  title: string;
  note?: string;
  path: string | null;
  deps?: unknown[];
  skip?: string[];
  extra?: ReactNode;
  max?: number;
}) {
  const q = useGet<unknown>(path, [path, ...deps]);
  return (
    <Section
      title={title}
      note={note}
      action={
        <Go quiet onClick={q.reload}>
          Refresh
        </Go>
      }
    >
      <Loaded q={q}>{(d) => <ResultView data={d} skip={skip} caption={title} max={max} />}</Loaded>
      {extra}
    </Section>
  );
}
