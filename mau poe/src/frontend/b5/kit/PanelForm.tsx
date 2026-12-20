import { useEffect, useMemo, useState } from "react";
import { Field } from "./Field";
import { ResultView } from "./ResultView";
import { announce } from "./a11y";
import { coerce, initialValues } from "./coerce";
import type { PanelSpec } from "./spec";
import { useRunner } from "./useRunner";
/** Spec-driven panel: form → typed request → real service call → rendered result. Validation happens before any request is sent. */
export function PanelForm({
  spec,
  plain,
  fileName,
}: {
  spec: PanelSpec;
  /** The page already shows the title, so the panel skips its own heading and identifier. */ plain?: boolean;
  /** Name for a downloaded result (default: the service identifier). */ fileName?: string;
}) {
  const [vals, setVals] = useState(() => initialValues(spec.fields));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const r = useRunner(spec.code);
  useEffect(() => {
    setVals(initialValues(spec.fields));
    setErrors({});
    if (spec.autorun) void r.run(coerce(spec, initialValues(spec.fields)).value ?? {});
  }, [spec.code]); // eslint-disable-line react-hooks/exhaustive-deps
  const visible = useMemo(
    () =>
      spec.fields.filter(
        (f) => !f.showWhen || String(vals[f.showWhen.field]) === String(f.showWhen.equals),
      ),
    [spec.fields, vals],
  );
  const submit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    const c = coerce(spec, vals);
    setErrors(c.errors);
    if (!c.ok) {
      announce(
        `${Object.keys(c.errors).length} problem${Object.keys(c.errors).length > 1 ? "s" : ""} in the form`,
      );
      const first = Object.keys(c.errors).find((k) => k !== "_form");
      if (first) document.getElementsByName(first)[0]?.focus();
      return;
    }
    if (spec.confirm && !window.confirm(spec.confirm)) return;
    await r.run(c.value);
    announce(`${spec.title} finished`);
  };
  return (
    <article className="panel" aria-labelledby="panel-title">
      {plain ? (
        <h2 id="panel-title" className="poe-sr-only">
          {spec.title}
        </h2>
      ) : (
        <>
          <h2 id="panel-title">{spec.title}</h2>
          <p className="code">{spec.code}</p>
          <p className="blurb">{spec.blurb}</p>
        </>
      )}
      <form onSubmit={submit} noValidate>
        {errors._form && (
          <p className="err" role="alert">
            {errors._form}
          </p>
        )}
        {visible.map((f) => (
          <Field
            key={f.name}
            f={f}
            value={vals[f.name] ?? ""}
            error={errors[f.name]}
            disabled={r.status === "running"}
            onChange={(v) => setVals((p) => ({ ...p, [f.name]: v }))}
          />
        ))}
        <div className="actions">
          <button type="submit" className="primary" disabled={r.status === "running"}>
            {r.status === "running" ? "Running…" : spec.autorun ? "Refresh" : "Run"}
          </button>
          <button
            type="button"
            onClick={() => {
              setVals(initialValues(spec.fields));
              setErrors({});
            }}
          >
            Reset
          </button>
        </div>
      </form>
      {r.status === "error" && r.error && (
        <div className="error-box" role="alert">
          <strong>
            {r.error.status ? `${r.error.status} ` : ""}
            {r.error.code}
          </strong>
          <p>{r.error.message}</p>
          {r.error.details !== undefined && (
            <details>
              <summary>Details</summary>
              <pre className="mono">{JSON.stringify(r.error.details, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
      {r.status === "done" && (
        <ResultView result={r.result} ms={r.ms} ranAt={r.ranAt} filename={fileName ?? spec.code} />
      )}
    </article>
  );
}
