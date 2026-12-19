// A65 REG — Compliance mapping and test evidence. Real routes (under /registry-reg37): POST /assessments/:id/map, POST /assessments/:id/unmap, GET /assessments/:id/requirements,
// GET /units/:id/assessment-coverage, GET|POST /evidence/access-control, POST /evidence/:id/attest, GET|POST /evidence/security, GET /evidence/security/overdue, GET|POST /evidence/accessibility.
// The requirement list comes from GET /compliance.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, nice, useAssessmentOptions, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { G5 } from "./regRoutes";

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

export function useRequirements() {
  const q = useGet<unknown>("/compliance");
  const rows = rowsOf(q.data, "items", "requirements");
  return {
    q,
    options: rows.map((r) => ({
      id: str(r.id),
      label: `${str(r.regulator)} · ${str(r.requirement ?? r.title).slice(0, 90)}`,
    })),
  };
}

export function AssessmentMapPanel() {
  const asm = useAssessmentOptions();
  const reqs = useRequirements();
  const [a, setA] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(a ? G5.getAssessmentsRequirements(a) : null, [a, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [req, setReq] = useState("");
  const [note, setNote] = useState("");
  const mapped = rowsOf(rec(q.data).requirements);
  const taken = new Set(mapped.map((r) => str(r.id)));
  const problem = !a
    ? "Choose the assessment."
    : !req
      ? "Choose the requirement."
      : taken.has(req)
        ? "This assessment is already mapped to that requirement."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Shows which regulator requirements an assessment helps prove, for example academic integrity
        or competency-based assessment.
      </Banner>
      <Status act={act} />
      <Choose1
        label="Assessment"
        value={a}
        onChange={setA}
        options={asm.options}
        none="Choose an assessment…"
        wide
      />
      {a && (
        <>
          <Section
            title={`Requirements this assessment supports${str(rec(q.data).assessment) ? ` — ${str(rec(q.data).assessment)}` : ""}`}
          >
            <Loaded q={q}>
              {() =>
                mapped.length === 0 ? (
                  <Empty>No requirement is mapped to this assessment.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {mapped.map((r) => (
                      <li
                        key={str(r.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          <span className="font-medium">{str(r.regulator)}</span> ·{" "}
                          {str(r.requirement)} <StatusPill status={str(r.status)} />
                        </span>
                        <TwoStep
                          label="Remove"
                          sure="Yes, remove the link"
                          danger
                          onYes={() =>
                            void act.run(
                              G5.postAssessmentsUnmap(a),
                              "POST",
                              { requirementId: str(r.id) },
                              "Link removed.",
                            )
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Link a requirement"
            submit="Link it"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  G5.postAssessmentsMap(a),
                  "POST",
                  { requirementId: req, note: note.trim() || undefined },
                  "Requirement linked.",
                )
              ) {
                setReq("");
                setNote("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Linking is off because: {problem}</p>}
            <Choose1
              label="Requirement"
              value={req}
              onChange={setReq}
              options={reqs.options}
              none="Choose a requirement…"
              wide
            />
            <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function UnitCoveragePanel() {
  const units = useUnitOptions();
  const [u, setU] = useState("");
  const [need, setNeed] = useState("1");
  const req = Math.max(1, Math.min(20, Math.trunc(Number(need) || 1)));
  const q = useGet<unknown>(u ? `${G5.getUnitsAssessmentCoverage(u)}?required=${req}` : null, [
    u,
    req,
  ]);
  const d = rec(q.data);
  const unc = rowsOf(d.uncovered);
  return (
    <div className="space-y-4">
      <Choose1
        label="Unit"
        value={u}
        onChange={setU}
        options={units.options}
        none="Choose a unit…"
        wide
      />
      <Field
        label="Requirements each assessment should carry at least"
        type="number"
        value={need}
        onChange={setNeed}
        hint="1 to 20"
      />
      {u && (
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Tally
                items={Object.entries(d)
                  .filter(([, v]) => typeof v === "number" || typeof v === "string")
                  .slice(0, 6)
                  .map(([k, v]) => ({ k: nice(k), v: String(v) }))}
              />
              {typeof d.covered === "number" && typeof d.total === "number" && d.total > 0 && (
                <Meter
                  value={num(d.covered)}
                  max={num(d.total)}
                  label="Assessments with enough requirements"
                />
              )}
              {unc.length === 0 ? (
                <Empty>Every assessment of this unit carries enough requirements.</Empty>
              ) : (
                <AutoTable
                  rows={unc}
                  caption="Assessments that do not carry enough requirements"
                  skip={["id"]}
                />
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function AccessEvidencePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(G5.getEvidenceAccessControl, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const reqs = useRequirements();
  const [req, setReq] = useState("");
  const rows = rowsOf(q.data, "items", "snapshots");
  return (
    <div className="space-y-4">
      <Banner>
        A snapshot records who can do what right now. Attesting says a person has reviewed it.
      </Banner>
      <Status act={act} />
      <div className="space-y-2">
        <Choose1
          label="For one requirement (optional)"
          value={req}
          onChange={setReq}
          options={reqs.options}
          none="Not tied to one requirement"
          wide
        />
        <Go
          busy={act.busy}
          onClick={() =>
            void act.run(
              G5.postEvidenceAccessControl,
              "POST",
              req ? { requirementId: req } : {},
              "Snapshot taken.",
            )
          }
        >
          Take a snapshot now
        </Go>
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No snapshot has been taken.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {stamp(str(r.generatedAt ?? r.createdAt))} · {asArr(r.findings).length}{" "}
                      findings
                    </span>
                    <StatusPill
                      status={str(r.attestedAt) ? "Attested" : str(r.status) || "Not attested"}
                    />
                  </div>
                  {!str(r.attestedAt) && (
                    <div className="mt-2">
                      <TwoStep
                        label="I have reviewed this"
                        sure="Yes, attest it with my name"
                        onYes={() =>
                          void act.run(G5.postEvidenceAttest(str(r.id)), "POST", {}, "Attested.")
                        }
                      />
                    </div>
                  )}
                  {asArr<unknown>(r.findings).length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-red-700">
                      {asArr<unknown>(r.findings)
                        .slice(0, 10)
                        .map((f, i) => (
                          <li key={i}>
                            {typeof f === "string"
                              ? f
                              : Object.values(rec(f))
                                  .map((x) => str(x))
                                  .join(" · ")}
                          </li>
                        ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

const SEC_KINDS = [
  { id: "pentest", label: "Penetration test" },
  { id: "vulnerability_scan", label: "Vulnerability scan" },
  { id: "acceptance", label: "Acceptance test" },
  { id: "restore_test", label: "Restore test" },
  { id: "code_review", label: "Code review" },
];
const A11Y_KINDS = [
  { id: "automated", label: "Automated scan" },
  { id: "manual", label: "Manual audit" },
  { id: "screen_reader", label: "Screen reader" },
  { id: "keyboard", label: "Keyboard only" },
  { id: "colour_contrast", label: "Colour contrast" },
];
const STANDARDS = ["WCAG 2.1 A", "WCAG 2.1 AA", "WCAG 2.1 AAA", "WCAG 2.2 AA"].map((s) => ({
  id: s,
  label: s,
}));

export function TestEvidencePanel({ family }: { family: "security" | "accessibility" }) {
  const sec = family === "security";
  const [n, setN] = useState(0);
  const list = useGet<unknown>(sec ? G5.getEvidenceSecurity : G5.getEvidenceAccessibility, [n]);
  const over = useGet<unknown>(sec ? G5.getEvidenceSecurityOverdue : null, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const reqs = useRequirements();
  const [f, setF] = useState({
    kind: sec ? "pentest" : "automated",
    area: "",
    standard: "WCAG 2.1 AA",
    by: "",
    date: "",
    ref: "",
    critical: "0",
    high: "0",
    medium: "0",
    low: "0",
    passed: true,
  });
  const [ticked, setTicked] = useState<string[]>([]);
  const set =
    <K extends keyof typeof f>(k: K) =>
    (v: (typeof f)[K]) =>
      setF((s) => ({ ...s, [k]: v }));
  const counts = [f.critical, f.high, f.medium, f.low].map((x) =>
    x.trim() === "" ? NaN : Number(x),
  );
  const today = new Date().toISOString().slice(0, 10);
  const problem =
    f.area.trim().length < 3
      ? "Say what was tested (3+ letters)."
      : f.by.trim().length < 2
        ? "Say who did the test."
        : !f.date
          ? "Choose the test date."
          : f.date > today
            ? "The test date cannot be in the future."
            : f.ref.trim().length < 3
              ? "Reference the report (file name, link or number)."
              : counts.some((c) => !Number.isInteger(c) || c < 0)
                ? "Finding counts must be whole numbers, 0 or more."
                : f.passed && (counts[0] > 0 || counts[1] > 0)
                  ? "A test with open critical or high findings cannot be recorded as passed."
                  : "";
  const rows = rowsOf(list.data, "items", "tests", "records");
  const overdue = rowsOf(over.data, "items", "overdue");
  return (
    <div className="space-y-4">
      <Status act={act} />
      {sec && overdue.length > 0 && (
        <Banner tone="warn">
          {overdue.length} test{overdue.length === 1 ? " is" : "s are"} due to be repeated:{" "}
          {overdue.map((o) => `${nice(str(o.kind))} on ${str(o.area)}`).join("; ")}.
        </Banner>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No test has been recorded.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    <span className="font-medium">{nice(str(r.kind))}</span> · {str(r.area)}
                    {str(r.standard) && ` · ${str(r.standard)}`}
                    <span className="block text-xs text-ink/60">
                      {dayOnly(str(r.performedAt))} by {str(r.performedBy)} · report{" "}
                      {str(r.reportRef)} · repeat by {dayOnly(str(r.retestDue))}
                    </span>
                  </span>
                  <StatusPill status={r.passed ? "Passed" : "Failed"} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Record a test"
        submit="Record the test"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Record<string, unknown> = {
            kind: f.kind,
            area: f.area.trim(),
            performedBy: f.by.trim(),
            performedAt: new Date(`${f.date}T00:00:00`).toISOString(),
            findings: { critical: counts[0], high: counts[1], medium: counts[2], low: counts[3] },
            passed: f.passed,
            reportRef: f.ref.trim(),
          };
          if (!sec) body.standard = f.standard;
          if (ticked.length) body.requirementIds = ticked;
          if (
            await act.run(
              sec ? G5.postEvidenceSecurity : G5.postEvidenceAccessibility,
              "POST",
              body,
              "Test recorded.",
            )
          )
            setF((s) => ({
              ...s,
              area: "",
              ref: "",
              date: "",
              critical: "0",
              high: "0",
              medium: "0",
              low: "0",
            }));
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <Select
          label="Kind of test"
          value={f.kind}
          onChange={set("kind")}
          options={sec ? SEC_KINDS : A11Y_KINDS}
        />
        {!sec && (
          <Select
            label="Standard"
            value={f.standard}
            onChange={set("standard")}
            options={STANDARDS}
          />
        )}
        <Field label="What was tested" value={f.area} onChange={set("area")} max={200} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Done by" value={f.by} onChange={set("by")} />
          <Field label="Date of the test" type="date" value={f.date} onChange={set("date")} />
        </div>
        <Field label="Report (file name, link or number)" value={f.ref} onChange={set("ref")} />
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Findings</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Field label="Critical" type="number" value={f.critical} onChange={set("critical")} />
            <Field label="High" type="number" value={f.high} onChange={set("high")} />
            <Field label="Medium" type="number" value={f.medium} onChange={set("medium")} />
            <Field label="Low" type="number" value={f.low} onChange={set("low")} />
          </div>
        </fieldset>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.passed}
            onChange={(e) => set("passed")(e.target.checked)}
          />{" "}
          The test passed
        </label>
        <Choose1
          label="Counts as evidence for (optional)"
          value=""
          onChange={(v) => v && !ticked.includes(v) && setTicked([...ticked, v])}
          options={reqs.options.filter((o) => !ticked.includes(o.id))}
          none="Add a requirement…"
          wide
        />
        {ticked.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-xs">
            {ticked.map((t) => (
              <li key={t}>
                <button
                  type="button"
                  className="min-h-[44px] rounded border border-line bg-white px-2"
                  onClick={() => setTicked(ticked.filter((x) => x !== t))}
                  aria-label="Remove requirement"
                >
                  {reqs.options.find((o) => o.id === t)?.label.slice(0, 50)} ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </FormCard>
    </div>
  );
}
