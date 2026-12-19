// B2 DIR-026 — approval thresholds: which amounts need which approvers, with a live "what route will this take" preview.
// Routes called: GET /workflows/definitions/catalogue, GET /workflows/definitions/:id/thresholds,
//   GET /workflows/definitions/:id/thresholds/preview, POST /workflows/definitions/:id/thresholds
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, Hint, PageHeader, ToneBadge } from "../ui57";
import { Select } from "../ui60";
import { numOrNullText, roleName } from "./wfShared";

const BASE = "/workflows";
type Cat = { id: string; name: string; version: number; valueUnit: string | null }[];
type Cfg = {
  definitionId: string;
  name: string;
  version: number;
  isLatest: boolean;
  valueUnit: string;
  bands: {
    order: number;
    name: string;
    approverRole: string;
    minAmount: number | null;
    maxAmount: number | null;
    description: string;
    namedApprovers: number;
  }[];
  issues: { severity: "error" | "warning"; stageOrder?: number; message: string }[];
};
type Preview = {
  amount: number;
  unit: string;
  route: { step: number; order: number; name: string; approverRole: string; band: string }[];
  skipped: { order: number; name: string; band: string }[];
};

export default function ApprovalThresholdsScreen() {
  const cat = useGet<Cat>(`${BASE}/definitions/catalogue`);
  const [id, setId] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Approval thresholds"
        intro="Decide from which amount each approver is needed. A small request can stop at the head of department; a large one also goes to the Deputy Principal and Principal."
      />
      <Loaded q={cat}>
        {(rows) => (
          <Select
            label="Workflow"
            value={id}
            onChange={setId}
            none="Choose a workflow"
            options={rows.map((r) => ({ id: r.id, label: `${r.name} (v${r.version})` }))}
          />
        )}
      </Loaded>
      {id ? (
        <Editor
          key={id}
          id={id}
          onSaved={(newId) => {
            cat.reload();
            setId(newId);
          }}
        />
      ) : (
        <Hint>Choose a workflow to see and change its thresholds.</Hint>
      )}
    </div>
  );
}

function Editor({ id, onSaved }: { id: string; onSaved: (id: string) => void }) {
  const q = useGet<Cfg>(`${BASE}/definitions/${id}/thresholds`);
  return <Loaded q={q}>{(c) => <Bands c={c} onSaved={onSaved} />}</Loaded>;
}

function Bands({ c, onSaved }: { c: Cfg; onSaved: (id: string) => void }) {
  const [rows, setRows] = useState(() =>
    c.bands.map((b) => ({
      order: b.order,
      min: b.minAmount === null ? "" : String(b.minAmount),
      max: b.maxAmount === null ? "" : String(b.maxAmount),
    })),
  );
  const [unit, setUnit] = useState(c.valueUnit);
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("250000");
  useEffect(
    () =>
      setRows(
        c.bands.map((b) => ({
          order: b.order,
          min: b.minAmount === null ? "" : String(b.minAmount),
          max: b.maxAmount === null ? "" : String(b.maxAmount),
        })),
      ),
    [c],
  );
  const act = useAction();
  const amt = numOrNullText(amount);
  const preview = useGet<Preview>(
    amt !== null ? `${BASE}/definitions/${c.definitionId}/thresholds/preview?amount=${amt}` : null,
    [c.definitionId],
  );
  const patch = (order: number, key: "min" | "max", v: string) =>
    setRows(rows.map((r) => (r.order === order ? { ...r, [key]: v } : r)));
  const dirty =
    c.bands.some((b) => {
      const r = rows.find((x) => x.order === b.order);
      return !r || numOrNullText(r.min) !== b.minAmount || numOrNullText(r.max) !== b.maxAmount;
    }) || unit !== c.valueUnit;
  const localIssues: string[] = [];
  for (const r of rows) {
    const lo = numOrNullText(r.min);
    const hi = numOrNullText(r.max);
    if (lo !== null && hi !== null && lo > hi)
      localIssues.push(`Stage ${r.order}: the lowest amount is above the highest.`);
  }
  if (!c.isLatest) localIssues.push("This is an older version. Choose the latest version.");
  if (!dirty) localIssues.push("Change a threshold first.");
  if (note.trim().length < 5)
    localIssues.push("Say why you are changing thresholds (at least 5 characters).");

  async function save() {
    const ok = await act.run(
      `${BASE}/definitions/${c.definitionId}/thresholds`,
      "POST",
      {
        bands: rows.map((r) => ({
          order: r.order,
          minAmount: numOrNullText(r.min),
          maxAmount: numOrNullText(r.max),
        })),
        valueUnit: unit,
        changeNote: note.trim(),
      },
      "Thresholds saved as a new version. Requests already running keep their old thresholds.",
    );
    if (ok) onSaved("");
  }
  return (
    <div className="space-y-4">
      {c.issues.map((i, k) => (
        <Banner
          key={k}
          tone={i.severity === "error" ? "danger" : "warn"}
          title={i.severity === "error" ? "Fix this" : "Check this"}
        >
          {i.message}
        </Banner>
      ))}
      <Card title={`${c.name} — version ${c.version}`}>
        <div className="mb-3 max-w-xs">
          <Field label="Currency label" value={unit} onChange={setUnit} max={10} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <caption className="sr-only">Approval bands by stage</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase text-ink/60">
                <th className="py-2 pr-3">Stage</th>
                <th className="pr-3">Approver</th>
                <th className="pr-3">From amount</th>
                <th className="pr-3">Up to amount</th>
                <th>Applies to</th>
              </tr>
            </thead>
            <tbody>
              {c.bands.map((b) => {
                const r = rows.find((x) => x.order === b.order)!;
                return (
                  <tr key={b.order} className="border-b border-line align-top">
                    <td className="py-2 pr-3 font-medium">
                      {b.order}. {b.name}
                    </td>
                    <td className="pr-3">
                      {b.namedApprovers > 0
                        ? `${b.namedApprovers} named`
                        : roleName(b.approverRole)}
                    </td>
                    <td className="pr-3">
                      <label className="sr-only" htmlFor={`min-${b.order}`}>
                        From amount for {b.name}
                      </label>
                      <input
                        id={`min-${b.order}`}
                        className="min-h-[44px] w-32 border border-line px-2"
                        inputMode="numeric"
                        value={r.min}
                        onChange={(e) => patch(b.order, "min", e.target.value)}
                        placeholder="No minimum"
                      />
                    </td>
                    <td className="pr-3">
                      <label className="sr-only" htmlFor={`max-${b.order}`}>
                        Up to amount for {b.name}
                      </label>
                      <input
                        id={`max-${b.order}`}
                        className="min-h-[44px] w-32 border border-line px-2"
                        inputMode="numeric"
                        value={r.max}
                        onChange={(e) => patch(b.order, "max", e.target.value)}
                        placeholder="No maximum"
                      />
                    </td>
                    <td className="text-xs text-ink/70">{b.description}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 space-y-2">
          <Field label="Why are you changing these?" value={note} onChange={setNote} />
          <button
            type="button"
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            disabled={act.busy || localIssues.length > 0}
            onClick={save}
          >
            Save as new version
          </button>
          {localIssues.length > 0 && <Hint>Save is off: {localIssues[0]}</Hint>}
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Card title="Try an amount">
        <div className="max-w-xs">
          <Field label={`Amount (${unit})`} value={amount} onChange={setAmount} />
        </div>
        {amt === null ? (
          <Hint>Enter an amount to see its route.</Hint>
        ) : (
          <Loaded q={preview}>
            {(p) => (
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  An amount of{" "}
                  <strong>
                    {p.unit} {p.amount.toLocaleString()}
                  </strong>{" "}
                  goes through:
                </p>
                <ol className="space-y-1">
                  {p.route.map((s) => (
                    <li key={s.order} className="border border-line bg-white px-3 py-2">
                      {s.step}. {s.name} — {roleName(s.approverRole)}{" "}
                      <span className="text-xs text-ink/60">({s.band})</span>
                    </li>
                  ))}
                  {p.route.length === 0 && (
                    <li>
                      <Banner tone="danger" title="No approver">
                        No stage applies to this amount. Close the gap above.
                      </Banner>
                    </li>
                  )}
                </ol>
                {p.skipped.length > 0 && (
                  <p className="text-xs text-ink/65">
                    Not needed: {p.skipped.map((s) => `${s.name} (${s.band})`).join("; ")}
                  </p>
                )}
                <ToneBadge
                  text={`${p.route.length} approval${p.route.length === 1 ? "" : "s"}`}
                  tone="neutral"
                />
              </div>
            )}
          </Loaded>
        )}
      </Card>
    </div>
  );
}
