// A65 SRE — Security resilience: the tamper-evident audit seal, restore tests, disaster-recovery exercises and the vulnerability register.
// Real routes (under /registry-sec): GET /audit-seal/status, GET /audit-seal/verify, POST /audit-seal/seal-now, GET|POST /restore-tests, GET /restore-tests/due, POST /restore-tests/:id/result,
// GET|POST /dr-exercises, GET /dr-exercises/due, POST /dr-exercises/:id/result, GET|POST /vulnerabilities, POST /vulnerabilities/:id/owner, /fixed, /false-positive, /accept-risk, POST /vulnerabilities/sweep.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Section } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { R } from "./sreRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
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
const iso = (v: string) => (v ? new Date(`${v}T09:00:00`).toISOString() : "");
const today = () => new Date().toISOString().slice(0, 10);

export function AuditSealPanel() {
  const [n, setN] = useState(0);
  const st = useGet<Rec>(R.getAuditSealStatus, [n]);
  const [last, setLast] = useState("200");
  const [asked, setAsked] = useState("");
  const ver = useGet<Rec>(asked || null, [asked]);
  const act = useAction(() => setN((x) => x + 1));
  const bad = !(Number(last) >= 1 && Number(last) <= 5000)
    ? "Check between 1 and 5000 entries."
    : "";
  return (
    <div className="space-y-4">
      <Banner>
        Audit entries are chained so that changing or deleting an old one breaks every later one.
        Sealing records the current end of the chain.
      </Banner>
      <Status act={act} />
      <Loaded q={st}>
        {(s) => (
          <div className="space-y-2 text-sm">
            <Tally
              items={Object.entries(s)
                .filter(([, v]) => typeof v === "number")
                .slice(0, 5)
                .map(([k, v]) => ({
                  k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                  v: v as number,
                }))}
            />
            {str(s.lastSealedAt) && <p>Last sealed {stamp(str(s.lastSealedAt))}.</p>}
          </div>
        )}
      </Loaded>
      <TwoStep
        label="Seal the audit log now"
        sure="Yes, seal it"
        onYes={() => void act.run(R.postAuditSealSealNow, "POST", {}, "Sealed.")}
      />
      <Section title="Check that nothing was altered">
        <Field
          label="Check the most recent entries"
          type="number"
          value={last}
          onChange={setLast}
        />
        {bad && <p className="text-xs text-ink/60">Checking is off because: {bad}</p>}
        <Go
          disabled={!!bad}
          onClick={() => setAsked(`${R.getAuditSealVerify}?last=${Number(last)}&t=${Date.now()}`)}
        >
          Check the chain
        </Go>
        {asked && (
          <Loaded q={ver}>
            {(v) => (
              <div
                role="status"
                className={`rounded border p-3 text-sm ${bool(v.ok ?? v.valid ?? v.intact) ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}
              >
                <p className="font-medium">
                  {bool(v.ok ?? v.valid ?? v.intact)
                    ? "The chain is intact."
                    : "The chain is broken."}
                </p>
                {str(v.message ?? v.reason) && <p>{str(v.message ?? v.reason)}</p>}
                {v.checked != null && <p className="text-xs">{num(v.checked)} entries checked.</p>}
                {str(v.brokenAt) && <p className="text-xs">First problem at {str(v.brokenAt)}.</p>}
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

function ExerciseBoard({ kind }: { kind: "restore" | "dr" }) {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(kind === "restore" ? R.getRestoreTests : R.getDrExercises, [n]);
  const due = useGet<unknown>(kind === "restore" ? R.getRestoreTestsDue : R.getDrExercisesDue, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [scope, setScope] = useState("");
  const [date, setDate] = useState("");
  const [target, setTarget] = useState("60");
  const [loss, setLoss] = useState("15");
  const [open, setOpen] = useState("");
  const [actual, setActual] = useState("");
  const [lossA, setLossA] = useState("0");
  const [sum, setSum] = useState(true);
  const [find, setFind] = useState("");
  const rows = rowsOf(list.data, "items", "tests", "exercises");
  const dueRows = rowsOf(due.data, "items", "tests", "exercises");
  const problem =
    scope.trim().length < 3
      ? "Say what is restored (for example “the database”)."
      : !date || date < today()
        ? "Choose a date from today."
        : !(Number(target) >= 1)
          ? "Give the target in minutes."
          : kind === "dr" && !(Number(loss) >= 0)
            ? "Give the data loss target in minutes (0 or more)."
            : "";
  const resProblem =
    !(Number(actual) >= 0) || actual === ""
      ? "Enter how many minutes it took."
      : kind === "dr" && !(Number(lossA) >= 0)
        ? "Enter minutes of data lost (0 or more)."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      {dueRows.length > 0 && (
        <Banner tone="warn">
          {dueRows.length} {kind === "restore" ? "restore test" : "exercise"}
          {dueRows.length === 1 ? " is" : "s are"} due:{" "}
          {dueRows.map((d) => str(d.scope)).join(", ")}.
        </Banner>
      )}
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>None planned yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                const done = !!str(r.completedAt ?? r.actualMinutes);
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(r.scope)}</span>
                      <StatusPill
                        status={
                          done
                            ? bool(r.passed ?? r.metTarget)
                              ? "passed"
                              : "completed"
                            : "planned"
                        }
                      />
                    </div>
                    <p className="text-xs text-ink/65">
                      Planned {dayOnly(str(r.scheduledFor))} · target {num(r.targetMinutes)} min
                      {r.actualMinutes != null ? ` · took ${num(r.actualMinutes)} min` : ""}
                      {kind === "dr" && r.dataLossMinutesActual != null
                        ? ` · lost ${num(r.dataLossMinutesActual)} min of data`
                        : ""}
                    </p>
                    {str(r.findings) && <p className="text-xs">{str(r.findings)}</p>}
                    {!done && (
                      <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                        {open === id ? "Cancel" : "Record the result"}
                      </Go>
                    )}
                    {open === id && (
                      <div className="mt-2 space-y-2">
                        <Field
                          label="Minutes it took"
                          type="number"
                          value={actual}
                          onChange={setActual}
                        />
                        {kind === "dr" ? (
                          <Field
                            label="Minutes of data lost"
                            type="number"
                            value={lossA}
                            onChange={setLossA}
                          />
                        ) : (
                          <label className="flex min-h-[44px] items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={sum}
                              onChange={(e) => setSum(e.target.checked)}
                            />{" "}
                            The checksum matched
                          </label>
                        )}
                        <Field
                          label="What you found (optional)"
                          value={find}
                          onChange={setFind}
                          area
                          rows={2}
                          max={2000}
                        />
                        {resProblem && (
                          <p className="text-xs text-ink/60">Saving is off because: {resProblem}</p>
                        )}
                        <Go
                          busy={act.busy}
                          disabled={!!resProblem}
                          onClick={async () => {
                            if (
                              await act.run(
                                kind === "restore"
                                  ? R.postRestoreTestsResult(id)
                                  : R.postDrExercisesResult(id),
                                "POST",
                                kind === "restore"
                                  ? {
                                      actualMinutes: Number(actual),
                                      checksumVerified: sum,
                                      findings: find.trim() || undefined,
                                    }
                                  : {
                                      actualMinutes: Number(actual),
                                      dataLossMinutesActual: Number(lossA),
                                      findings: find.trim() || undefined,
                                    },
                                "Result recorded.",
                              )
                            ) {
                              setOpen("");
                              setActual("");
                              setFind("");
                            }
                          }}
                        >
                          Save the result
                        </Go>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title={kind === "restore" ? "Plan a restore test" : "Plan a disaster-recovery exercise"}
        submit="Plan it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              kind === "restore" ? R.postRestoreTests : R.postDrExercises,
              "POST",
              kind === "restore"
                ? { scope: scope.trim(), scheduledFor: iso(date), targetMinutes: Number(target) }
                : {
                    scope: scope.trim(),
                    scheduledFor: iso(date),
                    targetMinutes: Number(target),
                    dataLossMinutesTarget: Number(loss),
                  },
              "Planned.",
            )
          )
            setScope("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Planning is off because: {problem}</p>}
        <Field label="What will be restored" value={scope} onChange={setScope} max={200} />
        <Field label="Date" type="date" value={date} onChange={setDate} />
        <Field
          label="Should take no more than (minutes)"
          type="number"
          value={target}
          onChange={setTarget}
        />
        {kind === "dr" && (
          <Field
            label="Most data you can afford to lose (minutes)"
            type="number"
            value={loss}
            onChange={setLoss}
          />
        )}
      </FormCard>
    </div>
  );
}
export const RestoreTestsPanel = () => <ExerciseBoard kind="restore" />;
export const DrExercisesPanel = () => <ExerciseBoard kind="dr" />;

const SEVERITY = ["critical", "high", "medium", "low"].map((s) => ({ id: s, label: nice(s) }));
export function VulnerabilityPanel() {
  const [status, setStatus] = useState("");
  const [sev, setSev] = useState("");
  const [late, setLate] = useState(false);
  const [n, setN] = useState(0);
  const q = useGet<unknown>(
    `${R.getVulnerabilities}?${status ? `status=${status}&` : ""}${sev ? `severity=${sev}&` : ""}${late ? "overdueOnly=true" : ""}`,
    [status, sev, late, n],
  );
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const [open, setOpen] = useState("");
  const [owner, setOwner] = useState("");
  const [note, setNote] = useState("");
  const [until, setUntil] = useState("");
  const [title, setTitle] = useState("");
  const [comp, setComp] = useState("");
  const [src, setSrc] = useState("scanner");
  const [sv, setSv] = useState("medium");
  const [cvss, setCvss] = useState("");
  const [desc, setDesc] = useState("");
  const rows = rowsOf(q.data, "items", "vulnerabilities");
  const problem =
    title.trim().length < 5
      ? "Give it a title (5+ letters)."
      : comp.trim().length < 2
        ? "Say which component is affected."
        : cvss && !(Number(cvss) >= 0 && Number(cvss) <= 10)
          ? "CVSS is a number from 0 to 10."
          : "";
  const notePb = note.trim().length < 10 ? "Write a note of 10+ letters." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select
          label="Status"
          value={status}
          onChange={setStatus}
          options={["open", "fixed", "false_positive", "accepted"].map((s) => ({
            id: s,
            label: nice(s),
          }))}
          none="Any"
        />
        <Select label="Severity" value={sev} onChange={setSev} options={SEVERITY} none="Any" />
        <label className="flex min-h-[44px] items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} /> Only
          overdue ones
        </label>
      </div>
      <TwoStep
        label="Re-check deadlines now"
        sure="Yes, run the check"
        onYes={() => void act.run(R.postVulnerabilitiesSweep, "POST", {}, "Deadlines checked.")}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No vulnerabilities match.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((v) => {
                const id = str(v.id);
                const isOpen = str(v.status) === "open";
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(v.title)}</span>
                      <span className="flex gap-1">
                        <StatusPill status={str(v.severity)} />
                        <StatusPill status={str(v.status)} />
                      </span>
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(v.component)} · {str(v.source)}
                      {v.cvss != null ? ` · CVSS ${num(v.cvss)}` : ""}
                      {str(v.dueAt) ? ` · fix by ${dayOnly(str(v.dueAt))}` : ""}
                      {bool(v.overdue) ? " · overdue" : ""}
                    </p>
                    {isOpen && (
                      <Go quiet onClick={() => setOpen(open === id ? "" : id)}>
                        {open === id ? "Close" : "Handle it"}
                      </Go>
                    )}
                    {open === id && (
                      <div className="mt-2 space-y-2">
                        <PersonPicker
                          labelText="Owner"
                          value={owner}
                          onChange={setOwner}
                          people={dir.people}
                          ok={dir.ok}
                        />
                        <Go
                          quiet
                          busy={act.busy}
                          disabled={!owner}
                          onClick={() =>
                            void act.run(
                              R.postVulnerabilitiesOwner(id),
                              "POST",
                              { ownerId: owner },
                              "Owner assigned.",
                            )
                          }
                        >
                          Assign the owner
                        </Go>
                        <Field
                          label="Note"
                          value={note}
                          onChange={setNote}
                          area
                          rows={2}
                          max={1000}
                        />
                        <Field
                          label="Accept the risk until (only for accepting)"
                          type="date"
                          value={until}
                          onChange={setUntil}
                        />
                        {notePb && (
                          <p className="text-xs text-ink/60">
                            The buttons below are off because: {notePb}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Go
                            busy={act.busy}
                            disabled={!!notePb}
                            onClick={() =>
                              void act.run(
                                R.postVulnerabilitiesFixed(id),
                                "POST",
                                { note: note.trim() },
                                "Marked fixed.",
                              )
                            }
                          >
                            It is fixed
                          </Go>
                          <TwoStep
                            label="It is a false alarm"
                            sure="Yes, false alarm"
                            disabled={!!notePb}
                            onYes={() =>
                              void act.run(
                                R.postVulnerabilitiesFalsePositive(id),
                                "POST",
                                { note: note.trim() },
                                "Marked as a false alarm.",
                              )
                            }
                          />
                          <TwoStep
                            label="Accept the risk"
                            sure="Yes, accept it until that date"
                            danger
                            disabled={!!notePb || !until || until <= today()}
                            onYes={() =>
                              void act.run(
                                R.postVulnerabilitiesAcceptRisk(id),
                                "POST",
                                { reason: note.trim(), until: iso(until) },
                                "Risk accepted.",
                              )
                            }
                          />
                        </div>
                        {(!until || until <= today()) && (
                          <p className="text-xs text-ink/60">
                            Accepting a risk needs a future date.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Record a vulnerability"
        submit="Record it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              R.postVulnerabilities,
              "POST",
              {
                title: title.trim(),
                component: comp.trim(),
                source: src,
                severity: sv,
                cvss: cvss ? Number(cvss) : undefined,
                description: desc.trim() || undefined,
              },
              "Recorded.",
            )
          ) {
            setTitle("");
            setDesc("");
            setCvss("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <Field label="Title" value={title} onChange={setTitle} max={200} />
        <Field label="Affected component" value={comp} onChange={setComp} max={120} />
        <Select
          label="Where it came from"
          value={src}
          onChange={setSrc}
          options={[
            { id: "scanner", label: "Automatic scan" },
            { id: "pentest", label: "Penetration test" },
            { id: "report", label: "A report from someone" },
            { id: "vendor", label: "A supplier notice" },
          ]}
        />
        <Select label="Severity" value={sv} onChange={setSv} options={SEVERITY} />
        <Field label="CVSS score (optional)" type="number" value={cvss} onChange={setCvss} />
        <Field
          label="Details (optional)"
          value={desc}
          onChange={setDesc}
          area
          rows={3}
          max={4000}
        />
      </FormCard>
    </div>
  );
}
