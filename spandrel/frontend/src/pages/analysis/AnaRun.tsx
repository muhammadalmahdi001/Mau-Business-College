import { ReactNode, createContext, useContext, useState } from "react";
import { api } from "../../api/client";
import { useAction } from "../../lib/hooks";
import { titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import { Alert, Badge, Button, Card, Empty, Select } from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";

export interface Col {
  name: string;
  dtype: string;
  unit?: string | null;
}
export interface DS {
  id: string;
  name: string;
  version: number;
  rows: number;
  columns: number;
  schema: Col[];
  role?: string;
}
export const DatasetCtx = createContext<{ ds: DS; reload: () => void } | null>(null);
export const useDataset = () => {
  const c = useContext(DatasetCtx);
  if (!c) throw new Error("no dataset");
  return c;
};

export const isNum = (c: Col) => c.dtype === "int" || c.dtype === "float";
export const isCat = (c: Col) =>
  c.dtype === "category" || c.dtype === "string" || c.dtype === "bool" || c.dtype === "text";
export const isDate = (c: Col) => c.dtype === "date" || c.dtype === "datetime";
const KIND_WORD: Record<string, string> = {
  int: "number",
  float: "number",
  category: "category",
  string: "text",
  text: "text",
  date: "date",
  datetime: "date",
  bool: "yes/no",
};

/** A column picker that only offers the columns that make sense for the job. */
export function ColPick({
  label,
  value,
  onChange,
  filter,
  optional,
  hint,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  filter?: (c: Col) => boolean;
  optional?: boolean;
  hint?: string;
  placeholder?: string;
}) {
  const { ds } = useDataset();
  const cols = ds.schema.filter((c) => !filter || filter(c));
  return (
    <Select
      label={label}
      hint={hint}
      value={value}
      onChange={onChange}
      placeholder={placeholder || (optional ? "None" : "Choose a column")}
      options={[
        ...(optional ? [{ value: "", label: "None" }] : []),
        ...cols.map((c) => ({ value: c.name, label: `${c.name} (${KIND_WORD[c.dtype] || c.dtype})` })),
      ]}
    />
  );
}
export function MultiCols({
  label,
  value,
  onChange,
  filter,
  hint,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  filter?: (c: Col) => boolean;
  hint?: string;
}) {
  const { ds } = useDataset();
  const cols = ds.schema.filter((c) => !filter || filter(c));
  return (
    <div>
      <div className="field-label">{label}</div>
      {hint && <div className="muted small">{hint}</div>}
      <div className="row wrap gap-sm mt-sm">
        {cols.map((c) => (
          <button
            key={c.name}
            type="button"
            className={`chip ${value.includes(c.name) ? "on" : ""}`}
            onClick={() => onChange(value.includes(c.name) ? value.filter((x) => x !== c.name) : [...value, c.name])}
          >
            {c.name}
          </button>
        ))}
        {!cols.length && <span className="muted small">No suitable columns.</span>}
      </div>
    </div>
  );
}

export interface RunOut {
  run_id: string;
  kind: string;
  result: any;
  duration_ms?: number;
  deterministic?: boolean;
}

/** Runs an analysis kind on the open dataset. `path` overrides the generic /run endpoint. */
export function useRunner(kind: string, path?: string) {
  const { ds } = useDataset();
  const toast = useToast();
  const [out, setOut] = useState<RunOut | null>(null);
  const a = useAction(
    async (params: Record<string, any>, label?: string) => {
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(params)) {
        if (v === "" || v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
        clean[k] = v;
      }
      const r = path
        ? await api.post<RunOut>(`/ana/datasets/${ds.id}${path}`, { ...clean, label })
        : await api.post<RunOut>(`/ana/datasets/${ds.id}/run`, { kind, params: clean, label });
      setOut(r);
      return r;
    },
    { onError: toast.fail },
  );
  return { run: a.run, busy: a.busy, out, clear: () => setOut(null) };
}

export function Outcome({ out, title = "Result" }: { out: RunOut | null; title?: string }) {
  const toast = useToast();
  const [exp, setExp] = useState<any>(null);
  const explain = useAction(async () => setExp(await api.post(`/ana/runs/${out!.run_id}/explain`, {})), {
    onError: toast.fail,
  });
  if (!out)
    return (
      <Card title={title}>
        <Empty title="Nothing yet">Fill in the options and run it.</Empty>
      </Card>
    );
  return (
    <Card
      title={title}
      actions={
        <div className="row gap-sm">
          {out.deterministic && <Badge kind="ok">Repeatable</Badge>}
          {out.run_id && (
            <Button size="xs" loading={explain.busy} onClick={() => explain.run()}>
              Explain in plain words
            </Button>
          )}
        </div>
      }
    >
      <div className="col gap">
        {exp && (
          <Alert kind="info" title="In plain language">
            <ResultView data={exp.explanation || exp} />
          </Alert>
        )}
        <ResultView data={out.result} />
      </div>
    </Card>
  );
}

/** Two-column layout: options on the left, outcome on the right. */
export function Workbench({
  title,
  sub,
  form,
  runner,
  onRun,
  runLabel = "Run",
  disabled,
}: {
  title: string;
  sub?: ReactNode;
  form: ReactNode;
  runner: ReturnType<typeof useRunner>;
  onRun: () => void;
  runLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title={title} sub={sub}>
        <div className="col gap">
          {form}
          <div>
            <Button variant="primary" loading={runner.busy} disabled={disabled} onClick={onRun}>
              {runLabel}
            </Button>
          </div>
        </div>
      </Card>
      <Outcome out={runner.out} />
    </div>
  );
}
export const kindLabel = (k: string) => titleCase(k.replace(/_/g, " "));
