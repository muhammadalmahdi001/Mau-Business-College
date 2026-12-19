// B5 AUD-011 — financial-control testing: plan a test, draw or list the sample, mark each item pass or exception, conclude.
// Routes called: GET /registry-b5-aud/control-tests[/options|/population|/:id]; POST /control-tests, /:id/draw, /:id/samples, /:id/samples/:sampleId/result, /:id/conclude, /:id/cancel
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, day, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b5-aud";
type Opts = {
  areas: { id: string; label: string }[];
  drawable: string[];
  audits: { id: string; title: string }[];
  canTest: boolean;
};
type Tally = { total: number; tested: number; passed: number; exceptions: number };
type Test = {
  id: string;
  code: string;
  controlName: string;
  area: string;
  objective: string;
  procedure: string;
  auditId: string | null;
  population: number;
  sampleSize: number;
  tolerableExceptions: number;
  periodFrom: string;
  periodTo: string;
  status: string;
  conclusion: string | null;
  conclusionNote: string | null;
  findingId: string | null;
  tester: string;
  concludedAt: string | null;
  tally: Tally;
  suggested: string | null;
};
type Sample = {
  id: string;
  reference: string;
  amountKes: number | null;
  result: string;
  note: string | null;
  testedAt: string | null;
};
const ST: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  planned: "neutral",
  testing: "warn",
  concluded: "ok",
  cancelled: "neutral",
};
const CT: Record<string, "ok" | "warn" | "danger"> = {
  effective: "ok",
  deficient: "warn",
  ineffective: "danger",
};
const minSample = (n: number) => (n <= 25 ? n : n <= 100 ? 25 : n <= 500 ? 40 : 60);

export default function ControlTestingScreen() {
  const opts = useGet<Opts>(`${BASE}/control-tests/options`);
  const list = useGet<{
    items: Test[];
    tally: { open: number; effective: number; notEffective: number };
  }>(`${BASE}/control-tests`);
  const [tab, setTab] = useState("tests");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Financial-control testing"
        intro="Test whether a finance control really works. Set the population and sample, test each item, and conclude. A control that fails its tolerance cannot be concluded as effective, and a failure on a test linked to an internal audit raises a finding on that audit."
      />
      <Loaded q={list}>
        {(d) => (
          <FigureRow>
            <Figure label="Tests in progress" value={d.tally.open} />
            <Figure label="Concluded effective" value={d.tally.effective} />
            <Figure label="Deficient or ineffective" value={d.tally.notEffective} />
          </FigureRow>
        )}
      </Loaded>
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Control tests"
              value={tab}
              onChange={(t) => {
                setTab(t);
                setOpen(null);
              }}
              tabs={[
                { id: "tests", label: "Tests" },
                ...(o.canTest ? [{ id: "new", label: "Plan a test" }] : []),
              ]}
            />
            <TabPanel id={tab}>
              {tab === "new" ? (
                <NewTest
                  o={o}
                  onDone={() => {
                    list.reload();
                    setTab("tests");
                  }}
                />
              ) : (
                <>
                  <Loaded q={list}>
                    {(d) => {
                      const cols: Column<Test>[] = [
                        {
                          key: "c",
                          head: "Test",
                          cell: (t) => (
                            <button
                              type="button"
                              className="min-h-[44px] text-left underline"
                              onClick={() => setOpen(t.id)}
                            >
                              {t.code}
                              <br />
                              <span className="text-xs no-underline">{t.controlName}</span>
                            </button>
                          ),
                          sort: (t) => t.code,
                        },
                        {
                          key: "a",
                          head: "Area",
                          cell: (t) => o.areas.find((a) => a.id === t.area)?.label ?? words(t.area),
                        },
                        {
                          key: "p",
                          head: "Tested",
                          cell: (t) => `${t.tally.tested}/${t.sampleSize}`,
                          align: "right",
                        },
                        {
                          key: "e",
                          head: "Exceptions",
                          cell: (t) => `${t.tally.exceptions} (tolerable ${t.tolerableExceptions})`,
                          align: "right",
                        },
                        {
                          key: "s",
                          head: "Status",
                          cell: (t) =>
                            t.conclusion ? (
                              <ToneBadge
                                text={words(t.conclusion)}
                                tone={CT[t.conclusion] ?? "neutral"}
                              />
                            ) : (
                              <ToneBadge text={words(t.status)} tone={ST[t.status] ?? "neutral"} />
                            ),
                          sort: (t) => t.status,
                        },
                      ];
                      return (
                        <DataTable
                          caption="Control tests"
                          columns={cols}
                          rows={d.items}
                          rowKey={(t) => t.id}
                          empty="No control tests yet."
                        />
                      );
                    }}
                  </Loaded>
                  {open && (
                    <TestDetail
                      key={open}
                      id={open}
                      o={o}
                      onClose={() => setOpen(null)}
                      onChanged={list.reload}
                    />
                  )}
                </>
              )}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}

function NewTest({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [f, setF] = useState({
    name: "",
    area: "",
    objective: "",
    procedure: "",
    audit: "",
    from: "",
    to: "",
    pop: "",
    size: "",
    tol: "0",
  });
  const drawable = o.drawable.includes(f.area);
  const pop = useGet<{ known: boolean; population: number | null; minSample: number | null }>(
    drawable && f.from && f.to && f.to > f.from
      ? `${BASE}/control-tests/population?area=${f.area}&from=${new Date(f.from).toISOString()}&to=${new Date(f.to).toISOString()}`
      : null,
    [f.area, f.from, f.to],
  );
  const act = useAction(onDone);
  const popN = Math.floor(Number(f.pop)) || 0;
  const min = minSample(popN);
  const why =
    f.name.trim().length < 5
      ? "Name the control."
      : !f.area
        ? "Choose the area."
        : f.objective.trim().length < 20
          ? "State the objective (20 characters)."
          : f.procedure.trim().length < 20
            ? "Describe the procedure (20 characters)."
            : !f.from || !f.to || f.to <= f.from
              ? "Choose a period that ends after it starts."
              : popN < 1
                ? "Enter the population."
                : Number(f.size) < min
                  ? `The sample must be at least ${min} for this population.`
                  : Number(f.size) > popN
                    ? "The sample cannot exceed the population."
                    : "";
  return (
    <form className="max-w-2xl space-y-3" onSubmit={(e) => e.preventDefault()}>
      <Field
        label="Control being tested"
        value={f.name}
        onChange={(v) => setF({ ...f, name: v })}
        max={200}
      />
      <SelectField
        label="Area"
        value={f.area}
        onChange={(v) => setF({ ...f, area: v })}
        blank="Choose…"
        options={o.areas}
      />
      <Field
        label="Control objective"
        value={f.objective}
        onChange={(v) => setF({ ...f, objective: v })}
        area
        rows={2}
        max={2000}
        hint="What the control is meant to prevent or detect."
      />
      <Field
        label="Test procedure"
        value={f.procedure}
        onChange={(v) => setF({ ...f, procedure: v })}
        area
        rows={3}
        max={4000}
        hint="What you will check on each item."
      />
      <DateBox label="Period from" value={f.from} onChange={(v) => setF({ ...f, from: v })} />
      <DateBox label="Period to" value={f.to} onChange={(v) => setF({ ...f, to: v })} />
      {drawable && (
        <Loaded q={pop}>
          {(p) =>
            p.known ? (
              <Banner
                tone="neutral"
                title={`The system holds ${p.population} items in this period`}
              >
                <ActionButton
                  kind="plain"
                  onClick={() =>
                    setF({ ...f, pop: String(p.population ?? ""), size: String(p.minSample ?? "") })
                  }
                >
                  Use this population and the smallest sample ({p.minSample})
                </ActionButton>
              </Banner>
            ) : null
          }
        </Loaded>
      )}
      <NumberBox
        label="Population (items in the period)"
        value={f.pop}
        onChange={(v) => setF({ ...f, pop: v })}
        min={1}
        hint={
          drawable
            ? "Must match what the system holds."
            : "Count from the ledger or register you are testing."
        }
      />
      <NumberBox
        label="Sample size"
        value={f.size}
        onChange={(v) => setF({ ...f, size: v })}
        min={1}
        hint={popN ? `At least ${min} for a population of ${popN}.` : undefined}
      />
      <NumberBox
        label="Tolerable exceptions"
        value={f.tol}
        onChange={(v) => setF({ ...f, tol: v })}
        min={0}
        hint="More exceptions than this and the control cannot be called effective."
      />
      <SelectField
        label="Link to an internal audit (optional)"
        value={f.audit}
        onChange={(v) => setF({ ...f, audit: v })}
        blank="Not linked"
        options={o.audits.map((a) => ({ id: a.id, label: a.title }))}
        hint="A failed control then raises a finding on that audit."
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/control-tests`,
              "POST",
              {
                controlName: f.name,
                area: f.area,
                objective: f.objective,
                procedure: f.procedure,
                auditId: f.audit || null,
                population: popN,
                sampleSize: Math.floor(Number(f.size)),
                tolerableExceptions: Math.floor(Number(f.tol)) || 0,
                periodFrom: new Date(f.from).toISOString(),
                periodTo: new Date(f.to).toISOString(),
              },
              "Test planned.",
            )
          }
        >
          Plan the test
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}
function TestDetail({
  id,
  o,
  onClose,
  onChanged,
}: {
  id: string;
  o: Opts;
  onClose: () => void;
  onChanged: () => void;
}) {
  const q = useGet<Test & { samples: Sample[] }>(`${BASE}/control-tests/${id}`);
  const [seed, setSeed] = useState(String(Math.floor(Math.random() * 1_000_000) + 1));
  const [lines, setLines] = useState("");
  const [note, setNote] = useState("");
  const [concl, setConcl] = useState("");
  const [cnote, setCnote] = useState("");
  const act = useAction(() => {
    setLines("");
    setNote("");
    q.reload();
    onChanged();
  });
  const post = (p: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/control-tests/${id}/${p}`, "POST", body, ok);
  return (
    <Loaded q={q}>
      {(t) => {
        const live = o.canTest && ["planned", "testing"].includes(t.status);
        const ready = t.tally.total === t.sampleSize && t.tally.tested === t.tally.total;
        const parsed = lines
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => {
            const [ref, amt] = l.split(/\s*[,\t]\s*/);
            return {
              reference: ref,
              amountKes: amt && Number.isFinite(Number(amt)) ? Math.floor(Number(amt)) : null,
            };
          });
        return (
          <Card
            title={`${t.code}: ${t.controlName}`}
            action={
              <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
                Close
              </button>
            }
          >
            <p className="text-sm">{t.objective}</p>
            <p className="mt-1 text-sm text-ink/80">Procedure: {t.procedure}</p>
            <p className="mt-1 text-xs text-ink/70">
              {day(t.periodFrom)} to {day(t.periodTo)} · population {t.population} · sample{" "}
              {t.sampleSize} · tolerable {t.tolerableExceptions} · tester {t.tester}
            </p>
            <FigureRow>
              <Figure label="Listed" value={`${t.tally.total}/${t.sampleSize}`} />
              <Figure label="Tested" value={t.tally.tested} />
              <Figure label="Passed" value={t.tally.passed} />
              <Figure label="Exceptions" value={t.tally.exceptions} />
            </FigureRow>
            {t.conclusion && (
              <Banner
                tone={CT[t.conclusion] ?? "neutral"}
                title={`Concluded ${t.conclusion} on ${when(t.concludedAt)}`}
              >
                {t.conclusionNote}
                {t.findingId ? " A finding was raised on the linked audit." : ""}
              </Banner>
            )}
            {t.samples.length === 0 ? (
              <Empty>No sample yet.</Empty>
            ) : (
              <table className="mt-3 w-full text-sm">
                <caption className="sr-only">Sample items</caption>
                <thead>
                  <tr className="text-left">
                    <th>Item</th>
                    <th className="text-right">Amount</th>
                    <th>Result</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {t.samples.map((s) => (
                    <SampleRow
                      key={s.id}
                      s={s}
                      live={live}
                      onSet={(r, n) =>
                        post(
                          `samples/${s.id}/result`,
                          { result: r, note: n },
                          r === "pass" ? "Marked pass." : "Marked as an exception.",
                        )
                      }
                      busy={act.busy}
                    />
                  ))}
                </tbody>
              </table>
            )}
            {live && t.samples.length === 0 && (
              <div className="mt-3 space-y-3 border-t pt-3">
                {o.drawable.includes(t.area) && (
                  <div className="flex flex-wrap items-end gap-3">
                    <NumberBox
                      label="Random seed"
                      value={seed}
                      onChange={setSeed}
                      min={1}
                      hint="The seed is kept in the audit trail so the draw can be repeated."
                    />
                    <ActionButton
                      busy={act.busy}
                      disabled={!(Number(seed) >= 1)}
                      why="Enter a seed."
                      onClick={() =>
                        post(
                          "draw",
                          { seed: Math.floor(Number(seed)) },
                          "Sample drawn from the records.",
                        )
                      }
                    >
                      Draw {t.sampleSize} items from the records
                    </ActionButton>
                  </div>
                )}
                <Field
                  label={
                    o.drawable.includes(t.area)
                      ? "…or list the items yourself"
                      : "List the items you picked"
                  }
                  value={lines}
                  onChange={setLines}
                  area
                  rows={5}
                  hint="One per line: reference, then an optional amount (e.g. VCH-0042, 18500)."
                />
                <ActionButton
                  busy={act.busy}
                  disabled={!parsed.length}
                  why="List at least one item."
                  onClick={() =>
                    post("samples", { items: parsed }, `${parsed.length} items added.`)
                  }
                >
                  Add {parsed.length || ""} items
                </ActionButton>
              </div>
            )}
            {live && t.samples.length > 0 && t.tally.total < t.sampleSize && (
              <div className="mt-3 space-y-2 border-t pt-3">
                <Field
                  label={`Add the remaining ${t.sampleSize - t.tally.total} items`}
                  value={lines}
                  onChange={setLines}
                  area
                  rows={4}
                  hint="One per line: reference, optional amount."
                />
                <ActionButton
                  busy={act.busy}
                  disabled={!parsed.length}
                  why="List at least one item."
                  onClick={() => post("samples", { items: parsed }, "Items added.")}
                >
                  Add items
                </ActionButton>
              </div>
            )}
            {live && (
              <div className="mt-3 space-y-3 border-t pt-3">
                {ready && t.suggested && (
                  <Hint>
                    The evidence supports: <strong>{t.suggested}</strong>. You can conclude worse
                    than that, never better.
                  </Hint>
                )}
                <SelectField
                  label="Conclusion"
                  value={concl}
                  onChange={setConcl}
                  blank={ready ? "Choose…" : "Test every item first"}
                  disabled={!ready}
                  options={[
                    { id: "effective", label: "Effective" },
                    { id: "deficient", label: "Deficient" },
                    { id: "ineffective", label: "Ineffective" },
                  ]}
                />
                <Field
                  label="Conclusion note"
                  value={cnote}
                  onChange={setCnote}
                  area
                  rows={3}
                  max={4000}
                  hint="At least 20 characters. Becomes the finding text if the control failed."
                />
                <div className="flex flex-wrap items-center gap-3">
                  <ActionButton
                    busy={act.busy}
                    disabled={!ready || !concl || cnote.trim().length < 20}
                    why={
                      !ready
                        ? "Test every item first."
                        : !concl
                          ? "Choose a conclusion."
                          : "Write the note."
                    }
                    onClick={() =>
                      post("conclude", { conclusion: concl, note: cnote }, "Concluded.")
                    }
                  >
                    Conclude the test
                  </ActionButton>
                  <Field label="Reason, if cancelling" value={note} onChange={setNote} max={500} />
                  <TwoStep
                    label="Cancel the test"
                    sure="Yes, cancel"
                    danger
                    disabled={note.trim().length < 10}
                    onYes={() => post("cancel", { note }, "Cancelled.")}
                  />
                </div>
              </div>
            )}
            <Notice msg={act.msg} err={act.err} />
          </Card>
        );
      }}
    </Loaded>
  );
}
function SampleRow({
  s,
  live,
  onSet,
  busy,
}: {
  s: Sample;
  live: boolean;
  onSet: (r: "pass" | "exception", note: string) => void;
  busy: boolean;
}) {
  const [note, setNote] = useState("");
  const [ex, setEx] = useState(false);
  return (
    <tr className="border-t align-top">
      <td className="py-1 pr-2">{s.reference}</td>
      <td className="text-right">
        {s.amountKes == null ? "—" : s.amountKes.toLocaleString("en-KE")}
      </td>
      <td className="px-2">
        <ToneBadge
          text={words(s.result)}
          tone={s.result === "pass" ? "ok" : s.result === "exception" ? "danger" : "neutral"}
        />
      </td>
      <td>
        {s.note && <span className="block text-xs text-ink/70">{s.note}</span>}
        {live && (
          <span className="flex flex-wrap items-center gap-2">
            <ActionButton kind="plain" busy={busy} onClick={() => onSet("pass", s.note ?? "")}>
              Pass
            </ActionButton>
            {!ex ? (
              <ActionButton kind="warn" onClick={() => setEx(true)}>
                Exception…
              </ActionButton>
            ) : (
              <>
                <Field label="What went wrong" value={note} onChange={setNote} max={500} />
                <ActionButton
                  kind="warn"
                  busy={busy}
                  disabled={note.trim().length < 10}
                  why="At least 10 characters."
                  onClick={() => {
                    onSet("exception", note);
                    setEx(false);
                  }}
                >
                  Record exception
                </ActionButton>
              </>
            )}
          </span>
        )}
      </td>
    </tr>
  );
}
