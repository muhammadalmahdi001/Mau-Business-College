// A65 SCA — Security scans, privacy impact assessments and cross-border transfers. Real routes (under /registry-sec36): GET|POST /scans/dependency|sast|dast,
// GET /pia, GET /pia/:id, POST /pia, POST /pia/:id/submit, POST /pia/:id/decide, GET /transfers, GET /transfers/unreviewed, POST /transfers, POST /transfers/:id/decide, GET /processors.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly } from "../ui56";
import { Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { AutoTable, Choose1, TextFile, nice } from "../ui61";
import { Section } from "../ui62";
import { S5 } from "./scaRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

const SCANS = [
  {
    id: "dependency",
    label: "Software packages",
    help: "Run “npm audit --json” and load the file it produces.",
    get: S5.getScansDependency,
    post: S5.postScansDependency,
  },
  {
    id: "sast",
    label: "Code scan (SARIF)",
    help: "Load the SARIF file made by your code scanner.",
    get: S5.getScansSast,
    post: S5.postScansSast,
  },
  {
    id: "dast",
    label: "Live site scan (ZAP)",
    help: "Load the JSON report from an OWASP ZAP scan.",
    get: S5.getScansDast,
    post: S5.postScansDast,
  },
];
export function ScansPanel() {
  const [kind, setKind] = useState("dependency");
  const s = SCANS.find((x) => x.id === kind) ?? SCANS[0];
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(s.get, [kind, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [tool, setTool] = useState("");
  const rows = rowsOf(hist.data, "items", "scans");
  let parseErr = "";
  if (text) {
    try {
      JSON.parse(text);
    } catch {
      parseErr = "That file is not valid JSON.";
    }
  }
  const problem = !text ? "Load a report file." : parseErr;
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="sca-kind"
        value={kind}
        onChange={(v) => {
          setKind(v);
          setText("");
          setName("");
        }}
        options={SCANS.map((x) => ({ id: x.id, label: x.label }))}
      />
      <FormCard
        title={`Load a ${s.label.toLowerCase()} report`}
        submit="Import the report"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              s.post,
              "POST",
              kind === "sast" ? { tool: tool.trim() || undefined, report: text } : { report: text },
              "Report imported.",
            )
          ) {
            setText("");
            setName("");
          }
        }}
      >
        <p className="text-xs text-ink/70">{s.help}</p>
        <TextFile
          label="Report file"
          accept=".json,.sarif,.txt"
          onText={(t, nm) => {
            setText(t);
            setName(nm);
          }}
        />
        {name && (
          <p className="text-xs">
            Loaded: {name} ({Math.round(text.length / 1024)} KB)
          </p>
        )}
        {kind === "sast" && (
          <Field label="Name of the scanning tool (optional)" value={tool} onChange={setTool} />
        )}
        {problem && <p className="text-xs text-ink/60">Importing is off because: {problem}</p>}
      </FormCard>
      <Section title="Earlier imports">
        <Loaded q={hist}>
          {() =>
            rows.length === 0 ? (
              <Empty>No report imported yet.</Empty>
            ) : (
              <AutoTable rows={rows} caption="Scan history" skip={["id", "raw", "findings"]} />
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

const CATS = [
  "identity",
  "contact",
  "academic",
  "financial",
  "health",
  "disability",
  "biometric",
  "location",
  "children",
  "images",
].map((c) => ({ id: c, label: nice(c) }));
type RiskRow = { risk: string; likelihood: string; impact: string; mitigation: string };
export function PiaPanel({ canDecide }: { canDecide: boolean }) {
  const [view, setView] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${S5.getPia}${view ? `?status=${view}` : ""}`, [view, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const one = useGet<unknown>(open ? S5.getPiaById(open) : null, [open, n]);
  const [note, setNote] = useState("");
  const [f, setF] = useState({ title: "", system: "", purpose: "", special: false });
  const [cats, setCats] = useState<string[]>([]);
  const [risks, setRisks] = useState<RiskRow[]>([
    { risk: "", likelihood: "3", impact: "3", mitigation: "" },
  ]);
  const rows = rowsOf(list.data, "items", "assessments");
  const d = rec(one.data);
  const rk = (r: RiskRow) =>
    r.risk.trim().length < 5
      ? "describe the risk (5+ letters)"
      : ![r.likelihood, r.impact].every(
            (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 5,
          )
        ? "likelihood and impact are 1 to 5"
        : "";
  const problem =
    f.title.trim().length < 5
      ? "Give the assessment a title (5+ letters)."
      : f.system.trim().length < 2
        ? "Name the system."
        : f.purpose.trim().length < 20
          ? "Explain the purpose in at least 20 letters."
          : cats.length === 0
            ? "Tick at least one kind of data."
            : (risks.map((r, i) => (rk(r) ? `Risk ${i + 1}: ${rk(r)}.` : "")).find(Boolean) ?? "");
  const noteBad = note.trim().length < 10 ? "Write a reason (10+ letters)." : "";
  const upd = (i: number, p: Partial<RiskRow>) =>
    setRisks((a) => a.map((r, j) => (i === j ? { ...r, ...p } : r)));
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="sca-pia"
        value={view}
        onChange={setView}
        options={[
          { id: "", label: "All" },
          { id: "draft", label: "Drafts" },
          { id: "submitted", label: "Waiting for a decision" },
          { id: "approved", label: "Approved" },
          { id: "rejected", label: "Rejected" },
        ]}
      />
      {open ? (
        <div className="space-y-3">
          <Go quiet onClick={() => setOpen("")}>
            ← Back
          </Go>
          <Loaded q={one}>
            {() => (
              <>
                <h2 className="text-lg font-semibold">{str(d.title)}</h2>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusPill status={str(d.status)} />
                  <span>System: {str(d.systemName)}</span>
                  {bool(d.specialCategory) && <StatusPill status="Sensitive data" />}
                  <span>Highest risk score {num(d.riskScore)} of 25</span>
                </div>
                <p className="text-sm">{str(d.purpose)}</p>
                <p className="text-sm">
                  Data: {asArr<string>(d.dataCategories).map(nice).join(", ")}
                </p>
                <AutoTable rows={asArr<Rec>(d.risks)} caption="Risks and how they are reduced" />
                {str(d.decisionNote) && (
                  <p className="text-sm">
                    Decision: {str(d.decisionNote)} ({str(d.decidedByName)}{" "}
                    {dayOnly(str(d.decidedAt))})
                  </p>
                )}
                {str(d.status) === "draft" && (
                  <TwoStep
                    label="Send for a decision"
                    sure="Yes, submit it"
                    onYes={() => void act.run(S5.postPiaSubmit(open), "POST", {}, "Submitted.")}
                  />
                )}
                {canDecide && str(d.status) === "submitted" && (
                  <div className="space-y-2 border-t border-line pt-2">
                    <Field
                      label="Reason for the decision"
                      value={note}
                      onChange={setNote}
                      area
                      max={500}
                    />
                    {noteBad && (
                      <p className="text-xs text-ink/60">Deciding is off because: {noteBad}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <TwoStep
                        label="Approve"
                        sure="Yes, approve"
                        disabled={!!noteBad}
                        onYes={async () => {
                          if (
                            await act.run(
                              S5.postPiaDecide(open),
                              "POST",
                              { approve: true, note: note.trim() },
                              "Approved.",
                            )
                          )
                            setNote("");
                        }}
                      />
                      <TwoStep
                        label="Reject"
                        sure="Yes, reject"
                        danger
                        disabled={!!noteBad}
                        onYes={async () => {
                          if (
                            await act.run(
                              S5.postPiaDecide(open),
                              "POST",
                              { approve: false, note: note.trim() },
                              "Rejected.",
                            )
                          )
                            setNote("");
                        }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </Loaded>
        </div>
      ) : (
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No assessment in this view.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)}>
                    <button
                      type="button"
                      className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-left text-sm"
                      onClick={() => setOpen(str(r.id))}
                    >
                      <span>
                        <span className="font-medium">{str(r.title)}</span>
                        <span className="block text-xs text-ink/60">
                          {str(r.systemName)} · risk {num(r.riskScore)}/25
                        </span>
                      </span>
                      <StatusPill status={str(r.status)} />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      <FormCard
        title="Start a privacy impact assessment"
        submit="Save as a draft"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              S5.postPia,
              "POST",
              {
                title: f.title.trim(),
                systemName: f.system.trim(),
                purpose: f.purpose.trim(),
                dataCategories: cats,
                specialCategory: f.special,
                risks: risks.map((r) => ({
                  risk: r.risk.trim(),
                  likelihood: Number(r.likelihood),
                  impact: Number(r.impact),
                  mitigation: r.mitigation.trim() || undefined,
                })),
              },
              "Draft saved.",
            )
          ) {
            setF({ title: "", system: "", purpose: "", special: false });
            setCats([]);
            setRisks([{ risk: "", likelihood: "3", impact: "3", mitigation: "" }]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
        <Field
          label="System or process"
          value={f.system}
          onChange={(v) => setF({ ...f, system: v })}
          max={120}
        />
        <Field
          label="Why the data is used"
          value={f.purpose}
          onChange={(v) => setF({ ...f, purpose: v })}
          area
        />
        <TickGroup legend="Kinds of data" value={cats} onChange={setCats} options={CATS} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.special}
            onChange={(e) => setF({ ...f, special: e.target.checked })}
          />{" "}
          It includes sensitive personal data
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Risks</legend>
          {risks.map((r, i) => (
            <div key={i} className="space-y-1 rounded border border-line bg-white p-2">
              <Field label={`Risk ${i + 1}`} value={r.risk} onChange={(v) => upd(i, { risk: v })} />
              <div className="grid grid-cols-2 gap-2">
                <Field
                  label="Likelihood (1-5)"
                  type="number"
                  value={r.likelihood}
                  onChange={(v) => upd(i, { likelihood: v })}
                />
                <Field
                  label="Impact (1-5)"
                  type="number"
                  value={r.impact}
                  onChange={(v) => upd(i, { impact: v })}
                />
              </div>
              <Field
                label="How it is reduced"
                value={r.mitigation}
                onChange={(v) => upd(i, { mitigation: v })}
              />
              {risks.length > 1 && (
                <Go quiet onClick={() => setRisks((a) => a.filter((_, j) => j !== i))}>
                  Remove this risk
                </Go>
              )}
            </div>
          ))}
          <Go
            quiet
            onClick={() =>
              setRisks((a) => [...a, { risk: "", likelihood: "3", impact: "3", mitigation: "" }])
            }
          >
            Add a risk
          </Go>
        </fieldset>
      </FormCard>
    </div>
  );
}

const MECH = [
  { id: "adequacy", label: "The country is judged adequate" },
  { id: "standard_clauses", label: "Standard contract clauses" },
  { id: "binding_rules", label: "Binding corporate rules" },
  { id: "consent", label: "The person consented" },
];
export function TransfersPanel({ canDecide }: { canDecide: boolean }) {
  const [n, setN] = useState(0);
  const reg = useGet<unknown>(S5.getTransfers, [n]);
  const un = useGet<unknown>(S5.getTransfersUnreviewed, [n]);
  const procs = useGet<unknown>("/registry-sec36/processors");
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ processor: "", country: "", mech: "standard_clauses", safe: "" });
  const [note, setNote] = useState("");
  const rows = rowsOf(reg.data, "items", "transfers");
  const pending = rowsOf(un.data, "items", "transfers");
  const problem = !f.processor
    ? "Choose the processor."
    : f.country.trim().length < 2
      ? "Name the destination country."
      : f.safe.trim().length < 10
        ? "Describe the safeguards (10+ letters)."
        : "";
  const noteBad = note.trim().length < 10 ? "Write a reason (10+ letters)." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {pending.length > 0 && (
        <Section title={`Waiting for review (${pending.length})`}>
          <ul className="space-y-2">
            {pending.map((t) => (
              <li key={str(t.id)} className="rounded border border-line bg-white p-3 text-sm">
                <div>
                  <span className="font-medium">
                    {str(t.processorName ?? rec(t.processor).name)}
                  </span>{" "}
                  → {str(t.country)} · {nice(str(t.mechanism))}
                </div>
                <div className="text-xs text-ink/70">{str(t.safeguards)}</div>
                {canDecide && (
                  <div className="mt-2 space-y-2">
                    <Field label="Reason" value={note} onChange={setNote} max={500} />
                    {noteBad && (
                      <p className="text-xs text-ink/60">Deciding is off because: {noteBad}</p>
                    )}
                    <div className="flex gap-2">
                      <TwoStep
                        label="Approve"
                        sure="Yes, approve"
                        disabled={!!noteBad}
                        onYes={async () => {
                          if (
                            await act.run(
                              S5.postTransfersDecide(str(t.id)),
                              "POST",
                              { approve: true, note: note.trim() },
                              "Transfer approved.",
                            )
                          )
                            setNote("");
                        }}
                      />
                      <TwoStep
                        label="Reject"
                        sure="Yes, reject"
                        danger
                        disabled={!!noteBad}
                        onYes={async () => {
                          if (
                            await act.run(
                              S5.postTransfersDecide(str(t.id)),
                              "POST",
                              { approve: false, note: note.trim() },
                              "Transfer rejected.",
                            )
                          )
                            setNote("");
                        }}
                      />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="All transfers abroad">
        <Loaded q={reg}>
          {() =>
            rows.length === 0 ? (
              <Empty>No transfer is registered.</Empty>
            ) : (
              <AutoTable
                rows={rows}
                caption="Transfer register"
                skip={["id", "processorId", "safeguards"]}
              />
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Ask to send data abroad"
        submit="Send the request"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              S5.postTransfers,
              "POST",
              {
                processorId: f.processor,
                country: f.country.trim(),
                mechanism: f.mech,
                safeguards: f.safe.trim(),
              },
              "Request sent for review.",
            )
          )
            setF({ processor: "", country: "", mech: "standard_clauses", safe: "" });
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Loaded q={procs}>
          {() => (
            <Choose1
              label="Service provider"
              value={f.processor}
              onChange={(v) => setF({ ...f, processor: v })}
              options={rowsOf(procs.data, "items", "processors").map((p) => ({
                id: str(p.id),
                label: `${str(p.name)} (${str(p.country)})`,
              }))}
              none="Choose…"
              wide
            />
          )}
        </Loaded>
        <Field
          label="Destination country"
          value={f.country}
          onChange={(v) => setF({ ...f, country: v })}
        />
        <Select
          label="Legal basis"
          value={f.mech}
          onChange={(v) => setF({ ...f, mech: v })}
          options={MECH}
        />
        <Field
          label="Safeguards in place"
          value={f.safe}
          onChange={(v) => setF({ ...f, safe: v })}
          area
        />
      </FormCard>
    </div>
  );
}
