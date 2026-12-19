// A63 INT — fairness and follow-through: wrong flags, repeat offences, overdue make-good work and the audit trail.
// Real routes (under /registry-int45): GET|POST /false-positives, POST /false-positives/:id/resolve, GET /false-positive-rates, GET /repeat-incidents, GET /repeat-incidents/summary,
// POST /repeat-incidents/:id/acknowledge, GET /students/:id/repeat-incidents, GET /remediation/overdue, GET /evidence/audit, GET /case-access-log, GET /case-access-refusals.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, Section, Stat, Stats, whole } from "../ui62";
import { I } from "./intRoutes";

const OUTCOMES = [
  { id: "confirmed_false_positive", label: "It was a wrong flag" },
  { id: "flag_stands", label: "The flag stands" },
];

/* ---------- wrong flags ---------- */

export function FalsePositivePanel() {
  const [status, setStatus] = useState("pending");
  const [n, setN] = useState(0);
  const [days, setDays] = useState("90");
  const q = useGet<unknown>(`${I.falsePositives}?status=${status}`, [status, n]);
  const rates = useGet<unknown>(`${I.falseRates}?days=${whole(days) ?? 90}`, [days, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).items ?? rec(q.data).reports ?? q.data);
  const r = rec(rates.data);
  const [caseId, setCaseId] = useState("");
  const [checkId, setCheckId] = useState("");
  const [reason, setReason] = useState("");
  const problem =
    !caseId.trim() && !checkId.trim()
      ? "Give a case or a similarity check."
      : reason.trim().length < 10
        ? "Explain why in at least 10 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Tools that spot copying are sometimes wrong. Here wrong flags are reported, decided by a
        person and counted, so we know how far to trust each tool.
      </Banner>
      <Section title="How often flags have been wrong">
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={730} suffix="days" />
        <Loaded q={rates}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Flags decided" value={num(r.decided ?? r.total)} />
                <Stat label="Wrong flags" value={num(r.falsePositives ?? r.confirmed)} />
                <Stat
                  label="Wrong share"
                  value={r.ratePct !== undefined ? `${Math.round(num(r.ratePct) * 10) / 10}%` : "—"}
                  tone={num(r.ratePct) > 20 ? "danger" : num(r.ratePct) > 10 ? "warn" : "ok"}
                />
              </Stats>
              <FactList
                data={r}
                skip={["decided", "total", "falsePositives", "confirmed", "ratePct"]}
              />
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Reports to decide">
        <Segmented
          name="Show"
          value={status}
          onChange={setStatus}
          options={[
            { id: "pending", label: "Waiting" },
            { id: "confirmed_false_positive", label: "Wrong flags" },
            { id: "flag_stands", label: "Flags that stood" },
          ]}
        />
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing here."
              title={(x) => str(x.caseTitle ?? x.caseId ?? x.similarityCheckId) || "A flag"}
              status={(x) => str(x.status)}
              meta={(x) => [
                { k: "Reported by", v: str(x.reportedByName ?? x.reportedBy) },
                { k: "When", v: str(x.createdAt) ? when(str(x.createdAt)) : "" },
                { k: "Outcome", v: str(x.resolution) },
              ]}
              body={(x) => <p className="whitespace-pre-line">{str(x.reason)}</p>}
              actions={(x) =>
                str(x.status) === "pending" ? (
                  <div className="flex flex-wrap gap-2">
                    {OUTCOMES.map((o) => (
                      <NoteBox
                        key={o.id}
                        labelText={`Why: ${o.label.toLowerCase()}`}
                        submit={o.label}
                        min={10}
                        onSubmit={async (note) => {
                          await act.run(
                            I.resolveFalse(str(x.id)),
                            "POST",
                            { to: o.id, resolution: note },
                            "Decision recorded.",
                          );
                        }}
                      />
                    ))}
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
      <FormCard
        title="Report a wrong flag"
        note="If a case or a similarity result is wrong (for example it flagged a quoted source), say so here. A person will decide."
        submit="Send the report"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = { reason: reason.trim() };
          if (caseId.trim()) body.caseId = caseId.trim();
          if (checkId.trim()) body.similarityCheckId = checkId.trim();
          if (await act.run(I.reportFalsePositive, "POST", body, "Report sent.")) {
            setReason("");
            setCaseId("");
            setCheckId("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
        <Field label="Case number (optional)" value={caseId} onChange={setCaseId} max={40} />
        <Field
          label="Similarity check number (optional)"
          value={checkId}
          onChange={setCheckId}
          max={40}
        />
        <Field
          label="Why it is wrong"
          value={reason}
          onChange={setReason}
          area
          rows={4}
          max={2000}
          required
        />
      </FormCard>
    </div>
  );
}

/* ---------- repeat offences ---------- */

export function RepeatPanel() {
  const dir = useDirectory();
  const [n, setN] = useState(0);
  const open = useGet<unknown>(I.repeatOpen, [n]);
  const sum = useGet<unknown>(I.repeatSummary, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [student, setStudent] = useState("");
  const history = useGet<unknown>(student ? I.studentRepeats(student) : null, [student]);
  const rows = asArr<Rec>(rec(open.data).incidents ?? open.data);
  const s = rec(sum.data);
  const tiers = asArr<Rec>(s.byTier ?? s.tiers);
  const past = asArr<Rec>(rec(history.data).incidents ?? history.data);
  return (
    <div className="space-y-4">
      <Banner>
        A second proven offence goes to the second-offence step, a third to a committee and a fourth
        to a disciplinary panel. Each step must be acknowledged by a person.
      </Banner>
      <Section title="Overview">
        <Loaded q={sum}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat
                  label="Waiting to be acknowledged"
                  value={num(s.open ?? rows.length)}
                  tone={rows.length ? "warn" : "ok"}
                />
                <Stat label="Learners involved" value={num(s.students ?? s.learners)} />
              </Stats>
              {tiers.length > 0 && <AutoTable rows={tiers} caption="Incidents by step" max={8} />}
              <FactList data={s} skip={["byTier", "tiers", "open", "students", "learners"]} />
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Repeat offences to acknowledge">
        <Loaded q={open}>
          {() => (
            <ItemList
              rows={rows}
              empty="No repeat offences are waiting."
              title={(r) => str(r.studentName ?? r.student) || "A learner"}
              status={(r) => words(str(r.tier))}
              tone={(r) => (str(r.tier) === "disciplinary_panel" ? "danger" : "warn")}
              meta={(r) => [
                { k: "Offences", v: String(num(r.count ?? r.offences)) },
                { k: "Since", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
              ]}
              actions={(r) => (
                <Go
                  onClick={() =>
                    void act.run(I.ackRepeat(str(r.id)), "POST", undefined, "Acknowledged.")
                  }
                >
                  I have seen this
                </Go>
              )}
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
      <Section title="One learner's history">
        <PersonPicker
          labelText="Learner"
          value={student}
          onChange={setStudent}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        {student && (
          <Loaded q={history}>
            {() =>
              past.length ? (
                <AutoTable rows={past} caption="Learner's integrity history" max={15} />
              ) : (
                <p className="text-sm text-ink/60">No integrity incidents on file.</p>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

/* ---------- overdue make-good work ---------- */

export function OverduePanel() {
  const q = useGet<unknown>(I.overdue);
  const rows = asArr<Rec>(rec(q.data).items ?? rec(q.data).overdue ?? q.data);
  return (
    <Section
      title="Make-good work that is late"
      note="Learning tasks assigned after a case that are past their due date."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing is overdue."
            title={(r) => str(r.title)}
            tone={() => "danger"}
            meta={(r) => [
              { k: "Learner", v: str(r.studentName ?? r.student) },
              { k: "Kind", v: words(str(r.kind)) },
              { k: "Was due", v: str(r.dueAt) ? when(str(r.dueAt)) : "" },
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}

/* ---------- the audit trail ---------- */

export function TrailPanel() {
  const [limit, setLimit] = useState("100");
  const [days, setDays] = useState("30");
  const log = useGet<unknown>(`${I.caseLog}?limit=${whole(limit) ?? 100}`, [limit]);
  const refusals = useGet<unknown>(`${I.refusals}?days=${whole(days) ?? 30}`, [days]);
  const audit = useGet<unknown>(I.evidenceAudit);
  const logRows = asArr<Rec>(rec(log.data).log ?? rec(log.data).entries ?? log.data);
  const refRows = asArr<Rec>(rec(refusals.data).refusals ?? refusals.data);
  const a = rec(audit.data);
  const bad = asArr<Rec>(a.tampered ?? a.problems ?? a.altered);
  const [which, setWhich] = useState("opened");
  return (
    <div className="space-y-4">
      <Segmented
        name="Which record"
        value={which}
        onChange={setWhich}
        options={[
          { id: "opened", label: "Who opened cases" },
          { id: "refused", label: "Who was turned away" },
          { id: "seals", label: "Evidence seals" },
        ]}
      />
      {which === "opened" && (
        <Section title="Who opened which case" note="Newest first.">
          <NumBox
            label="Show"
            value={limit}
            onChange={setLimit}
            min={10}
            max={500}
            suffix="entries"
          />
          <Loaded q={log}>
            {() =>
              logRows.length ? (
                <AutoTable rows={logRows} caption="Case openings" max={25} />
              ) : (
                <p className="text-sm text-ink/60">Nobody has opened a case.</p>
              )
            }
          </Loaded>
        </Section>
      )}
      {which === "refused" && (
        <Section
          title="People who tried to open a case and were refused"
          note="Repeated attempts by the same person deserve a conversation."
        >
          <NumBox
            label="Look back"
            value={days}
            onChange={setDays}
            min={1}
            max={365}
            suffix="days"
          />
          <Loaded q={refusals}>
            {() =>
              refRows.length ? (
                <AutoTable rows={refRows} caption="Refused attempts" max={25} />
              ) : (
                <Banner tone="ok">Nobody was refused.</Banner>
              )
            }
          </Loaded>
        </Section>
      )}
      {which === "seals" && (
        <Section
          title="Are all evidence seals intact?"
          note="Checks every item of evidence on every case."
        >
          <Loaded q={audit}>
            {() => (
              <div className="space-y-2">
                {bad.length ? (
                  <Banner tone="danger" title="Evidence that no longer matches its seal">
                    <AutoTable rows={bad} caption="Altered evidence" max={20} />
                  </Banner>
                ) : (
                  <Banner tone="ok">Every item of evidence matches its seal.</Banner>
                )}
                <FactList data={a} skip={["tampered", "problems", "altered"]} />
              </div>
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}
