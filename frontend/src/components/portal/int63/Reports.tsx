// A63 INT — integrity reports for committees, and honest referencing for learners.
// Real routes (under /registry-int45): POST /integrity-reports/build, POST|GET /integrity-reports, POST /integrity-reports/compare,
// POST /submissions/:id/citation-check, GET /submissions/:id/citation-checks, GET /remediation/mine.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, toLocalInput, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { FactList, iso } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { I } from "./intRoutes";

const monthAgo = () => toLocalInput(new Date(Date.now() - 30 * 86_400_000));

export function ReportsPanel() {
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(toLocalInput(new Date()));
  const [n, setN] = useState(0);
  const built = useResult<unknown>();
  const saved = useGet<unknown>(`${I.reports}?limit=30`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const cmp = useResult<unknown>();
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const rows = asArr<Rec>(rec(saved.data).reports ?? saved.data);
  const bad =
    !from || !to
      ? "Choose both dates."
      : new Date(from).getTime() >= new Date(to).getTime()
        ? "The start must be before the end."
        : "";
  const opts = rows.map((r) => ({
    id: str(r.id),
    label: `${when(str(r.createdAt))}: ${str(r.title) || "Report"}`,
  }));
  const b = rec(built.data);
  return (
    <div className="space-y-4">
      <Section
        title="Make a report"
        note="Cases, outcomes, wrong flags and make-good work between two dates. Preview first; save it when it looks right."
      >
        <div className="flex flex-wrap gap-3">
          <label className="block text-sm font-medium">
            From
            <input
              type="datetime-local"
              className="input mt-1 block"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            To
            <input
              type="datetime-local"
              className="input mt-1 block"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        {bad && <p className="text-xs text-ink/60">The buttons are off because: {bad}</p>}
        <div className="flex flex-wrap gap-2">
          <Go
            busy={built.busy}
            disabled={!!bad}
            onClick={() => void built.run(I.buildReport, "POST", { from: iso(from), to: iso(to) })}
          >
            Preview
          </Go>
          <Go
            quiet
            busy={act.busy}
            disabled={!!bad}
            onClick={() =>
              void act.run(I.saveReport, "POST", { from: iso(from), to: iso(to) }, "Report saved.")
            }
          >
            Save this report
          </Go>
        </div>
        {built.err && (
          <p role="alert" className="text-sm text-red-700">
            {built.err}
          </p>
        )}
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
        {built.data !== null && (
          <div className="space-y-2 border-t border-line pt-2">
            <Stats>
              <Stat label="Cases opened" value={num(b.cases ?? b.opened)} />
              <Stat label="Concerns supported" value={num(b.supported ?? b.concernSupported)} />
              <Stat label="Wrong flags" value={num(b.falsePositives)} />
              <Stat label="Learning responses" value={num(b.educational ?? b.remediation)} />
            </Stats>
            <ResultView data={b} />
          </div>
        )}
      </Section>
      <Section title="Saved reports">
        <Loaded q={saved}>
          {() => (
            <ItemList
              rows={rows}
              empty="No reports saved yet."
              title={(r) => str(r.title) || `Report of ${when(str(r.createdAt))}`}
              meta={(r) => [
                {
                  k: "Period",
                  v: r.from && r.to ? `${when(str(r.from))} to ${when(str(r.to))}` : "",
                },
                { k: "Saved by", v: str(r.createdByName ?? r.createdBy) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      {rows.length > 1 && (
        <FormCard
          title="Compare two reports"
          note="See what changed between two periods."
          submit="Compare"
          busy={cmp.busy}
          err={cmp.err}
          disabled={!before || !after || before === after}
          onSubmit={async () => {
            await cmp.run(I.compareReports, "POST", { before, after });
          }}
        >
          {(!before || !after || before === after) && (
            <p className="text-xs text-ink/60">
              Compare is off until you pick two different reports.
            </p>
          )}
          <Select
            label="Earlier"
            value={before}
            onChange={setBefore}
            none="Choose…"
            options={opts}
          />
          <Select label="Later" value={after} onChange={setAfter} none="Choose…" options={opts} />
          {cmp.data !== null && <ResultView data={cmp.data} />}
        </FormCard>
      )}
    </div>
  );
}

/* ---------- referencing ---------- */

export function CitationPanel() {
  const [sub, setSub] = useState("");
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const hist = useGet<unknown>(sub.trim() ? I.citeHistory(sub.trim()) : null, [sub, n]);
  const rows = asArr<Rec>(rec(hist.data).checks ?? hist.data);
  return (
    <div className="space-y-4">
      <Banner>
        The citation check looks for quotes without a source and sources that are listed but never
        used. It teaches; it does not punish.
      </Banner>
      <Section title="Check my submission">
        <Field
          label="Submission number"
          value={sub}
          onChange={setSub}
          max={40}
          hint="Shown on your submission receipt."
        />
        <Go
          busy={act.busy}
          disabled={!sub.trim()}
          onClick={() =>
            void act.run(
              I.citeSubmission(sub.trim()),
              "POST",
              undefined,
              "Checked. See the result below.",
            )
          }
        >
          Check the references
        </Go>
        {!sub.trim() && (
          <span className="ml-2 text-xs text-ink/60">Type your submission number first.</span>
        )}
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
      {sub.trim() && (
        <Section title="Earlier checks of this submission">
          <Loaded q={hist}>
            {() =>
              rows.length ? (
                <ul className="space-y-2">
                  {rows.map((r, i) => (
                    <li key={str(r.id) || i} className="border border-line bg-white p-3 text-sm">
                      <p className="font-medium">
                        {r.createdAt ? when(str(r.createdAt)) : `Check ${i + 1}`}
                      </p>
                      <FactList data={r} skip={["id", "createdAt", "submissionId"]} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink/60">No checks yet.</p>
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}

/* ---------- the learner's make-good work ---------- */

export function MyRemediation() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>("/registry-int45/remediation/mine", [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(q.data).items ?? rec(q.data).remediation ?? q.data);
  const [text, setText] = useState<Record<string, string>>({});
  return (
    <Section
      title="Work I have been asked to do"
      note="Doing this well can bring a case to a close without a sanction."
    >
      <Loaded q={q}>
        {() => (
          <ul className="space-y-3">
            {rows.length === 0 && (
              <li className="text-sm text-ink/60">Nothing has been assigned to you.</li>
            )}
            {rows.map((r) => {
              const id = str(r.id);
              const t = text[id] ?? "";
              return (
                <li key={id} className="space-y-2 border border-line bg-white p-3 text-sm">
                  <p className="font-medium">{str(r.title)}</p>
                  <p className="text-xs text-ink/60">
                    {words(str(r.kind))}, due {r.dueAt ? when(str(r.dueAt)) : "—"},{" "}
                    {words(str(r.status))}
                  </p>
                  {str(r.status) === "assigned" && (
                    <>
                      <Field
                        label="What you did"
                        value={t}
                        onChange={(v) => setText({ ...text, [id]: v })}
                        area
                        rows={4}
                        max={4000}
                        hint="Describe it, or paste a link to the work."
                      />
                      <Go
                        busy={act.busy}
                        disabled={t.trim().length < 10}
                        onClick={() =>
                          void act.run(
                            `/registry-int45/remediation/${id}/submit`,
                            "POST",
                            { evidence: t.trim() },
                            "Sent for checking.",
                          )
                        }
                      >
                        Send it in
                      </Go>
                      {t.trim().length < 10 && (
                        <span className="ml-2 text-xs text-ink/60">
                          Write at least 10 letters to send.
                        </span>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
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
  );
}
