// A47 — one register feature on screen: its reads load by themselves as live panels (lists open into records), actions on a record sit beside that record, everything else is a labelled form.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { buildRequest, isAutoLoad, isRowOp } from "../../lib/workspace-render";
import type { WOp, WSection } from "../../lib/workspace-types";
import { ErrorState, LoadingState } from "../portal/StateViews";
import { useConfirm } from "../portal/useConfirm";
import DataView from "./DataView";
import OpForm from "./OpForm";

type Portal = "student" | "trainer" | "admin";

function Panel({ op, rowOps, reloadKey }: { op: WOp; rowOps: WOp[]; reloadKey: number }) {
  const [data, setData] = useState<unknown>(undefined);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  const [open, setOpen] = useState<{ op: WOp; id: string } | null>(null);
  const [confirm, dialog] = useConfirm();
  const load = useCallback(async () => {
    setErr("");
    setData(undefined);
    try {
      const { url } = buildRequest(op, {});
      setData(await apiFetch<unknown>(url));
    } catch (e) {
      setErr((e as Error).message || "Could not load this.");
    }
  }, [op]);
  useEffect(() => {
    void load();
  }, [load, n, reloadKey]);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-display text-base">{op.l}</h3>
        <button type="button" onClick={() => setN(n + 1)} className="text-sm text-navy underline">
          Refresh
        </button>
      </div>
      {err ? (
        <ErrorState message={err} onRetry={() => setN(n + 1)} />
      ) : data === undefined ? (
        <LoadingState />
      ) : (
        <DataView
          data={data}
          renderRowActions={(row) => {
            const id = row.id !== undefined ? String(row.id) : "";
            if (!id)
              return (
                <p className="text-xs text-ink/55">
                  This record has no id, so actions are not available.
                </p>
              );
            return (
              <>
                {rowOps.map((r) => (
                  <button
                    key={r.m + r.p}
                    type="button"
                    className={
                      r.m === "DELETE"
                        ? "btn-secondary border-red-700 text-red-800"
                        : "btn-secondary"
                    }
                    onClick={async () => {
                      if (
                        r.m === "DELETE" &&
                        !(await confirm({
                          title: `${r.l}?`,
                          body: "This cannot be undone.",
                          confirmLabel: "Remove",
                          danger: true,
                        }))
                      )
                        return;
                      setOpen({ op: r, id });
                    }}
                  >
                    {r.l}
                  </button>
                ))}
                {open && (
                  <div className="mt-3 w-full border border-line bg-cream/40 p-3">
                    <p className="mb-2 text-sm font-medium">{open.op.l}</p>
                    <OpForm
                      key={open.op.p + open.id}
                      op={open.op}
                      rowId={open.id}
                      onDone={() => setN((x) => x + 1)}
                    />
                  </div>
                )}
                {dialog}
              </>
            );
          }}
        />
      )}
    </div>
  );
}

export default function SectionView({ section, portal }: { section: WSection; portal: Portal }) {
  const ops = section.ops.filter((o) => o.pt.includes(portal));
  const reads = ops.filter(isAutoLoad);
  // Operations that act on one record of a list: one path parameter, and either a change or a look-up of that record.
  const rowOpsForRows = ops.filter((o) => isRowOp(o));
  const rest = ops.filter((o) => !isAutoLoad(o));
  const [reloadKey, setReload] = useState(0);
  return (
    <article aria-labelledby={`sec-${section.code}`} className="space-y-6">
      <header>
        <p className="font-mono text-xs text-ink/50">{section.code}</p>
        <h2 id={`sec-${section.code}`} className="font-display text-xl">
          {section.title}
        </h2>
      </header>
      {reads.length > 0 && (
        <div className="space-y-6">
          {reads.map((o) => (
            <div key={o.m + o.p} className="border border-line bg-white p-4">
              <Panel op={o} rowOps={rowOpsForRows} reloadKey={reloadKey} />
            </div>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <div className="border border-line bg-white">
          <h3 className="border-b border-line px-4 py-3 font-display text-base">
            {reads.length ? "Actions and look-ups" : "What you can do here"}
          </h3>
          <ul className="divide-y divide-line">
            {rest.map((o) => (
              <li key={o.m + o.p}>
                <details className="group">
                  <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm hover:bg-cream/60">
                    <span>{o.l}</span>
                    <span className="text-xs text-ink/50">
                      {o.m === "GET"
                        ? "Look up"
                        : o.m === "DELETE"
                          ? "Remove"
                          : o.m === "PUT"
                            ? "Change"
                            : "Do"}
                    </span>
                  </summary>
                  <div className="border-t border-line bg-cream/30 px-4 py-4">
                    <OpForm op={o} onDone={() => o.m !== "GET" && setReload((x) => x + 1)} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!reads.length && !rest.length && (
        <p className="text-sm text-ink/60">Nothing in this feature is available to your portal.</p>
      )}
    </article>
  );
}
