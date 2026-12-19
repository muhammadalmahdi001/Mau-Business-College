// A59 EXT — the external examiner's own desk: when each appointment runs and whether access is open now, the confidentiality terms to accept, the papers and the marked sample for review,
// how the sample compares with the whole cohort, discrepancies to raise with the examination office, the end-of-appointment report, conflicts of interest, and a log of what was looked at.
// Real routes: GET /registry-ext/my/access-windows|my/courses|my/discrepancies|my/conflicts|my/confidentiality, GET /registry-ext/confidentiality/terms, POST /registry-ext/appointments/:id/confidentiality,
// GET /registry-ext/appointments/:id/verification|report, PUT /registry-ext/appointments/:id/report, POST /registry-ext/appointments/:id/report/submit,
// GET /registry-ext/assessments/:id/paper|sample|grade-review|marking-consistency, POST /registry-ext/assessments/:id/sample/redraw|discrepancies, POST /registry-ext/courses/:id/conflict,
// GET /registry-ext/trail, and GET /examiner/queue (the papers open to this examiner). The server decides what each appointment allows.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Check,
  Field,
  Figure,
  FigureRow,
  TwoStep,
  useCall,
  plural,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  DataTable,
  Fold,
  PageHeader,
  ToneBadge,
  asArr,
  bool,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain, Timeline } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  Options,
  Panel,
  Tally,
  daysUntil,
  dayOf,
  idOf,
  pick,
  stampOf,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";

const B = "/registry-ext";
const links = [
  { to: "/admin/examiner", label: "Papers to moderate" },
  { to: "/admin/examiner-desk", label: "Examiner desk" },
];
const TABS = [
  { id: "appt", label: "My appointments" },
  { id: "review", label: "Papers and samples" },
  { id: "disc", label: "Discrepancies" },
  { id: "report", label: "My report" },
  { id: "conf", label: "Conflicts of interest" },
  { id: "trail", label: "What I have viewed" },
];
const DISCREPANCY_KINDS = [
  { id: "marking_inconsistent", label: "Marking is inconsistent" },
  { id: "marks_total_wrong", label: "Marks do not add up" },
  { id: "guide_unclear", label: "The marking guide is unclear" },
  { id: "question_error", label: "A question has an error" },
  { id: "grade_boundary", label: "A grade boundary looks wrong" },
  { id: "other", label: "Something else" },
];
const RECOMMENDATIONS = [
  {
    id: "confirm" as const,
    label: "Confirm the results",
    note: "The assessment and marking are sound.",
  },
  {
    id: "confirm_with_changes" as const,
    label: "Confirm, with changes",
    note: "Sound overall, but the changes in your summary should be made.",
  },
  {
    id: "do_not_confirm" as const,
    label: "Do not confirm",
    note: "Problems are serious enough that the results should not stand yet.",
  },
];
type Paper = {
  id: string;
  title: string;
  type: string;
  totalMarks: number;
  course: string;
  reviewed: boolean;
};
const toPaper = (r: Rec): Paper => ({
  id: str(r.id),
  title: str(r.title),
  type: str(r.type),
  totalMarks: num(r.totalMarks),
  course: str(r.course),
  reviewed: !!r.myReview,
});

/** The papers open to this examiner. */
function usePapers() {
  const q = useGet<unknown>("/examiner/queue");
  return {
    q,
    papers: asArr<Rec>(q.data)
      .map(toPaper)
      .filter((p) => p.id),
  };
}

/* ---------- my appointments ---------- */
function ApptTab() {
  const win = useGet<unknown>(`${B}/my/access-windows`);
  const courses = useGet<unknown>(`${B}/my/courses`);
  const terms = useGet<unknown>(`${B}/confidentiality/terms`);
  const mine = useGet<unknown>(`${B}/my/confidentiality`);
  const accept = useAction(() => {
    mine.reload();
    win.reload();
  });
  const [agree, setAgree] = useState(false);
  const [picked, setPicked] = useState("");
  const verify = useGet<unknown>(picked ? `${B}/appointments/${picked}/verification` : null, [
    picked,
  ]);
  const rows = asArr<Rec>(win.data);
  const cs = asArr<Rec>(courses.data);
  const t = rec(terms.data);
  const ack = rec(mine.data);
  const termsText = str(t.text, str(t.body));
  const version = str(t.version);
  const needsAck = rows.some((r) => !bool(r.accessNow) && /confidential/i.test(str(r.why)));
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Appointments" value={rows.length} />
        <Figure
          label="Open to me now"
          value={rows.filter((r) => bool(r.accessNow)).length}
          tone={rows.some((r) => bool(r.accessNow)) ? "ok" : "warn"}
        />
        <Figure label="Courses" value={cs.filter((c) => bool(c.access)).length} />
        <Figure
          label="Days left (soonest)"
          value={
            rows.length ? Math.max(0, Math.min(...rows.map((r) => num(r.daysLeft, 999)))) : "—"
          }
        />
      </FigureRow>
      {needsAck && (
        <Banner tone="warn" title="Accept the confidentiality terms">
          You cannot see papers until you accept the terms below for each appointment.
        </Banner>
      )}
      <Panel
        title="My appointments"
        note="Access to papers and scripts is only open while an appointment is running and the terms are accepted."
      >
        <Loaded q={win}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have no appointments."
              tone={(r) =>
                !bool(r.accessNow) ? "warn" : num(r.daysLeft, 99) <= 7 ? "warn" : undefined
              }
              title={(r) => pick(r, "scope", "title") || `Appointment ending ${dayOf(r.validTo)}`}
              status={(r) => (bool(r.accessNow) ? "open now" : str(r.status))}
              meta={(r) => [
                { k: "From", v: dayOf(r.validFrom) },
                { k: "To", v: dayOf(r.validTo) },
                {
                  k: "Days left",
                  v: r.daysLeft === null || r.daysLeft === undefined ? "" : String(num(r.daysLeft)),
                },
                { k: "Why not open", v: bool(r.accessNow) ? "" : pick(r, "why") },
              ]}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setPicked(picked === idOf(r) ? "" : idOf(r))}>
                    {picked === idOf(r) ? "Hide identity check" : "Identity check"}
                  </Go>
                  {version && (
                    <Go
                      busy={accept.busy}
                      disabled={!agree}
                      onClick={() =>
                        void accept.run(
                          `${B}/appointments/${idOf(r)}/confidentiality`,
                          "POST",
                          { version, accepted: true },
                          "Terms accepted for this appointment.",
                        )
                      }
                    >
                      Accept terms for this appointment
                    </Go>
                  )}
                </>
              )}
            />
          )}
        </Loaded>
        {picked && (
          <Loaded q={verify}>
            {() => {
              const v = rec(verify.data);
              return (
                <Banner tone={bool(v.verified) ? "ok" : "warn"}>
                  {bool(v.verified)
                    ? "Your identity has been verified."
                    : str(
                        v.message,
                        "Your identity has not been verified yet. The examination office will contact you.",
                      )}
                </Banner>
              );
            }}
          </Loaded>
        )}
        <Notice msg={accept.msg} err={accept.err} />
      </Panel>
      <Panel title="Confidentiality terms" note={version ? `Version ${version}` : undefined}>
        <Loaded q={terms}>
          {() => (
            <>
              <Fold title="Read the terms" open={!!needsAck}>
                <p className="whitespace-pre-wrap text-sm text-ink/85">
                  {termsText || "No terms are published."}
                </p>
              </Fold>
              {Object.keys(ack).length > 0 && (
                <Tally
                  items={[
                    {
                      k: "Accepted",
                      v: bool(ack.accepted) ? "Yes" : "Not yet",
                      tone: bool(ack.accepted) ? "ok" : "warn",
                    },
                    { k: "Version accepted", v: str(ack.version, "—") },
                    { k: "When", v: ack.at ? stampOf(ack.at) : "—" },
                  ]}
                />
              )}
              <Check
                label="I have read the terms and I agree to keep every paper, script and mark confidential."
                checked={agree}
                onChange={setAgree}
              />
            </>
          )}
        </Loaded>
      </Panel>
      <Panel title="Courses I may look at">
        <Loaded q={courses}>
          {() => (
            <DataTable
              caption="Courses covered by my appointments"
              rows={cs}
              rowKey={(r) => str(r.courseId)}
              empty="No courses are linked to your appointments."
              columns={[
                {
                  key: "c",
                  head: "Course",
                  sort: (r) => str(r.title),
                  cell: (r) => (
                    <span>
                      {str(r.title)}
                      <span className="block text-xs text-ink/55">
                        {pick(r, "code")} {pick(r, "programme")}
                      </span>
                    </span>
                  ),
                },
                { key: "p", head: "Papers", align: "right", cell: (r) => num(r.papers) },
                {
                  key: "v",
                  head: "Viewed",
                  align: "right",
                  cell: (r) => `${num(r.viewed)} of ${num(r.papers)}`,
                },
                {
                  key: "a",
                  head: "Access",
                  cell: (r) =>
                    bool(r.withdrawn) ? (
                      <ToneBadge text="withdrawn (conflict)" tone="warn" />
                    ) : bool(r.access) ? (
                      <ToneBadge text="open" tone="ok" />
                    ) : (
                      <span title={pick(r, "why")}>
                        <ToneBadge text="closed" tone="warn" />
                      </span>
                    ),
                },
                {
                  key: "e",
                  head: "Ends",
                  sort: (r) => str(r.validTo),
                  cell: (r) => dayOf(r.validTo),
                },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- papers and samples ---------- */
type Dist = { label: string; value: number };
const distOf = (d: unknown): Dist[] => {
  const o = rec(d);
  const arr = asArr<Rec>(o, "grades", "bands", "rows");
  if (arr.length)
    return arr.map((g) => ({
      label: pick(g, "grade", "band", "label"),
      value: num(g.count, num(g.n)),
    }));
  return Object.entries(o)
    .filter(([, v]) => typeof v === "number")
    .map(([k, v]) => ({ label: k, value: v as number }));
};
function ReviewTab() {
  const { q, papers } = usePapers();
  const [paperId, setPaperId] = useState("");
  const paper = useCall<unknown>();
  const sample = useCall<unknown>();
  const grade = useCall<unknown>();
  const cons = useCall<unknown>();
  const redraw = useCall<unknown>();
  const p = papers.find((x) => x.id === paperId);
  const sm = rec(redraw.data ?? sample.data);
  const sampleRows = asArr<Rec>(sm, "rows", "scripts", "sample", "items");
  const g = rec(grade.data);
  const c = rec(cons.data);
  const pap = rec(paper.data);
  const questions = asArr<Rec>(pap, "questions");
  const cNums = Object.entries(c).filter(([, v]) => typeof v === "number") as [string, number][];
  const pick1 = (id: string) => {
    setPaperId(id);
    paper.setData(null);
    sample.setData(null);
    redraw.setData(null);
    grade.setData(null);
    cons.setData(null);
  };
  return (
    <div className="space-y-4">
      <Panel title="Choose a paper">
        <Loaded q={q}>
          {() => (
            <Pick
              label="Paper"
              value={paperId}
              onChange={pick1}
              options={papers.map((x) => ({
                id: x.id,
                label: `${x.title} — ${x.course}${x.reviewed ? " (reviewed)" : ""}`,
              }))}
              none={papers.length ? "Choose a paper…" : "No papers are open to you"}
            />
          )}
        </Loaded>
        {p && (
          <div className="flex flex-wrap gap-2">
            <Go busy={paper.busy} onClick={() => void paper.call(`${B}/assessments/${p.id}/paper`)}>
              Open the paper
            </Go>
            <Go
              quiet
              busy={sample.busy}
              onClick={() => void sample.call(`${B}/assessments/${p.id}/sample`)}
            >
              Draw my sample of scripts
            </Go>
            <Go
              quiet
              busy={grade.busy}
              onClick={() => void grade.call(`${B}/assessments/${p.id}/grade-review`)}
            >
              Check grade spread
            </Go>
            <Go
              quiet
              busy={cons.busy}
              onClick={() => void cons.call(`${B}/assessments/${p.id}/marking-consistency`)}
            >
              Check marking consistency
            </Go>
          </div>
        )}
        {[paper, sample, grade, cons, redraw].map(
          (x, i) =>
            x.err && (
              <p key={i} role="alert" className="text-sm text-red-700">
                {x.err}
              </p>
            ),
        )}
      </Panel>
      {paper.data !== null && (
        <Panel title={pick(rec(pap.assessment), "title") || p?.title || "The paper"}>
          <Tally
            items={[
              { k: "Total marks", v: num(rec(pap.assessment).totalMarks, p?.totalMarks ?? 0) },
              { k: "Questions", v: num(pap.questionTotal, questions.length) },
              {
                k: "Time allowed",
                v: rec(pap.assessment).durationMinutes
                  ? `${num(rec(pap.assessment).durationMinutes)} min`
                  : "—",
              },
            ]}
          />
          {str(rec(pap.assessment).instructions) && (
            <p className="rounded bg-cream/60 p-2 text-sm">
              {str(rec(pap.assessment).instructions)}
            </p>
          )}
          <div className="space-y-2">
            {questions.map((qn) => (
              <Fold
                key={num(qn.number)}
                title={`Question ${num(qn.number)} — ${num(qn.marks)} marks`}
                meta={label(str(qn.type))}
              >
                <p className="whitespace-pre-wrap text-sm">{str(qn.prompt)}</p>
                {qn.markingGuide !== null && qn.markingGuide !== undefined && (
                  <p className="mt-2 whitespace-pre-wrap rounded bg-cream/60 p-2 text-xs">
                    Marking guide:{" "}
                    {typeof qn.markingGuide === "string"
                      ? qn.markingGuide
                      : JSON.stringify(qn.markingGuide)}
                  </p>
                )}
              </Fold>
            ))}
          </div>
        </Panel>
      )}
      {(sample.data !== null || redraw.data !== null) && (
        <Panel
          title="My sample"
          note="A sample is drawn once so your review is repeatable. You may redraw it up to twice."
        >
          <ItemList
            rows={sampleRows}
            empty="The sample is empty."
            title={(r) =>
              `Script ${pick(r, "candidateCode", "code", "label") || idOf(r).slice(0, 6)}`
            }
            meta={(r) => [
              { k: "Mark", v: str(r.score ?? r.mark) },
              { k: "Grade", v: pick(r, "grade") },
              { k: "Why chosen", v: label(pick(r, "band", "reason", "stratum")) },
            ]}
          />
          {p && (
            <TwoStep
              label="Draw a different sample"
              sure="Yes, redraw"
              onYes={() => void redraw.call(`${B}/assessments/${p.id}/sample/redraw`, "POST")}
            />
          )}
        </Panel>
      )}
      {grade.data !== null && (
        <Panel title="Is the sample typical of the whole cohort?">
          {typeof g.representative === "boolean" && (
            <Banner tone={bool(g.representative) ? "ok" : "warn"}>
              {bool(g.representative)
                ? "The sample matches the cohort’s grades."
                : "The sample differs from the cohort."}{" "}
              {str(g.note)}
            </Banner>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h4 className="mb-1 text-sm font-semibold">Whole cohort</h4>
              <BarList
                items={distOf(g.cohort)}
                total={Math.max(1, ...distOf(g.cohort).map((d) => d.value))}
              />
            </div>
            <div>
              <h4 className="mb-1 text-sm font-semibold">My sample</h4>
              <BarList
                items={distOf(g.sample)}
                total={Math.max(1, ...distOf(g.sample).map((d) => d.value))}
              />
            </div>
          </div>
          {g.passMarkPercent !== undefined && (
            <p className="text-xs text-ink/60">Pass mark: {num(g.passMarkPercent)}%.</p>
          )}
        </Panel>
      )}
      {cons.data !== null && (
        <Panel
          title="Marking consistency"
          note="How far markers’ marks agree on the same kinds of work."
        >
          <Tally
            items={cNums
              .slice(0, 8)
              .map(([k, v]) => ({ k: label(k), v: Number.isInteger(v) ? v : v.toFixed(2) }))}
          />
          {asArr<Rec>(c, "flags", "markers", "rows").length > 0 && (
            <ItemList
              rows={asArr<Rec>(c, "flags", "markers", "rows")}
              title={(r) => pick(r, "marker", "name", "label", "question") || "Marker"}
              meta={(r) => [
                { k: "Note", v: pick(r, "note", "detail", "message") },
                { k: "Spread", v: str(r.spread ?? r.sd) },
              ]}
            />
          )}
        </Panel>
      )}
    </div>
  );
}

/* ---------- discrepancies ---------- */
function DiscTab() {
  const { papers } = usePapers();
  const mine = useGet<unknown>(`${B}/my/discrepancies`);
  const [paperId, setPaperId] = useState("");
  const [kind, setKind] = useState("");
  const [detail, setDetail] = useState("");
  const [code, setCode] = useState("");
  const send = useAction(() => {
    mine.reload();
    setDetail("");
    setCode("");
  });
  const rows = asArr<Rec>(mine.data);
  const open = rows.filter((r) => !["resolved"].includes(str(r.state)));
  return (
    <div className="space-y-4">
      <Explain title="What to raise here">
        A discrepancy is anything you cannot sign off: marks that do not add up, a marking guide
        that was not followed, a question with an error. The examination office must respond to each
        one before your report can be accepted as clean.
      </Explain>
      <FigureRow>
        <Figure label="Raised" value={rows.length} />
        <Figure label="Not yet resolved" value={open.length} tone={open.length ? "warn" : "ok"} />
        <Figure
          label="Disputed"
          value={rows.filter((r) => str(r.state) === "disputed").length}
          tone={rows.some((r) => str(r.state) === "disputed") ? "danger" : "ok"}
        />
      </FigureRow>
      <Panel title="Raise a discrepancy">
        <Pick
          label="Paper"
          value={paperId}
          onChange={setPaperId}
          options={papers.map((x) => ({ id: x.id, label: `${x.title} — ${x.course}` }))}
          none="Choose a paper…"
        />
        <Pick
          label="What kind of problem"
          value={kind}
          onChange={setKind}
          options={DISCREPANCY_KINDS}
          none="Choose…"
        />
        <Field
          label="Candidate code (optional)"
          value={code}
          onChange={setCode}
          hint="Use the anonymous code from the script, never a name."
        />
        <Field
          label="Describe the problem"
          value={detail}
          onChange={setDetail}
          area
          rows={5}
          max={2000}
          hint="At least 20 characters. Say what you saw and what you expected."
          required
        />
        <Go
          busy={send.busy}
          disabled={!paperId || !kind || detail.trim().length < 20}
          onClick={() =>
            void send.run(
              `${B}/assessments/${paperId}/discrepancies`,
              "POST",
              { kind, detail: detail.trim(), candidateCode: code.trim() || null },
              "Raised. The examination office has been told.",
            )
          }
        >
          Raise it
        </Go>
        <Notice msg={send.msg} err={send.err} />
      </Panel>
      <Panel title="What I have raised">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have not raised any discrepancies."
              tone={(r) => (str(r.state) === "disputed" ? "danger" : undefined)}
              title={(r) =>
                `${DISCREPANCY_KINDS.find((k) => k.id === str(r.kind))?.label ?? label(str(r.kind))}${pick(r, "assessmentTitle") ? ` — ${pick(r, "assessmentTitle")}` : ""}`
              }
              status={(r) => str(r.state)}
              meta={(r) => [
                { k: "Candidate", v: pick(r, "candidateCode") },
                { k: "Raised", v: stampOf(r.createdAt) },
              ]}
              body={(r) => (
                <>
                  <p className="whitespace-pre-wrap text-ink/85">{pick(r, "detail")}</p>
                  {pick(r, "responseNote", "note") && (
                    <p className="mt-1 rounded bg-cream/60 p-2 text-xs">
                      Office reply: {pick(r, "responseNote", "note")}
                    </p>
                  )}
                </>
              )}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- my report ---------- */
function ReportTab() {
  const win = useGet<unknown>(`${B}/my/access-windows`);
  const [appt, setAppt] = useState("");
  const rep = useGet<unknown>(appt ? `${B}/appointments/${appt}/report` : null, [appt]);
  const [summary, setSummary] = useState("");
  const [rec1, setRec1] = useState<"confirm" | "confirm_with_changes" | "do_not_confirm">(
    "confirm",
  );
  const [loaded, setLoaded] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useAction(rep.reload);
  const submit = useAction(rep.reload);
  const r = rec(rep.data);
  const report = rec(r.report);
  const metrics = rec(r.metrics);
  const status = str(report.status, "none");
  if (appt && rep.data && loaded !== appt) {
    setLoaded(appt);
    setSummary(str(report.summary));
    const rc = str(report.recommendation);
    if (rc === "confirm" || rc === "confirm_with_changes" || rc === "do_not_confirm") setRec1(rc);
  }
  const mNums = Object.entries(metrics).filter(([, v]) => typeof v === "number") as [
    string,
    number,
  ][];
  const locked = status === "submitted" || status === "acknowledged";
  const rows = asArr<Rec>(win.data);
  return (
    <div className="space-y-4">
      <Panel title="Which appointment is the report for?">
        <Pick
          label="Appointment"
          value={appt}
          onChange={(v) => {
            setAppt(v);
            setLoaded("");
          }}
          options={rows.map((x) => ({
            id: idOf(x),
            label: `${pick(x, "scope") || "Appointment"} — ends ${dayOf(x.validTo)}`,
          }))}
          none="Choose…"
        />
      </Panel>
      {appt && (
        <Loaded q={rep}>
          {() => (
            <>
              <Banner
                tone={
                  status === "acknowledged" ? "ok" : status === "submitted" ? "neutral" : "warn"
                }
                title={
                  status === "none"
                    ? "No report started"
                    : status === "submitted"
                      ? "Submitted — waiting for the office"
                      : status === "acknowledged"
                        ? "Received by the examination office"
                        : "Draft"
                }
              >
                {locked
                  ? "A submitted report cannot be changed."
                  : "Save a draft as often as you like. Nothing is sent until you submit."}
              </Banner>
              {mNums.length > 0 && (
                <Panel
                  title="What your review covered"
                  note="Counted automatically from what you opened and raised."
                >
                  <Tally items={mNums.slice(0, 8).map(([k, v]) => ({ k: label(k), v }))} />
                </Panel>
              )}
              <Panel title="Your report">
                <Options
                  labelText="Your recommendation"
                  value={rec1}
                  onChange={setRec1}
                  options={RECOMMENDATIONS}
                />
                <Field
                  label="Summary of your findings"
                  value={summary}
                  onChange={setSummary}
                  area
                  rows={10}
                  max={8000}
                  hint="What you reviewed, what was good, and what must change."
                  disabled={locked}
                />
                {!locked && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <Go
                        quiet
                        busy={save.busy}
                        disabled={!summary.trim()}
                        onClick={() =>
                          void save.run(
                            `${B}/appointments/${appt}/report`,
                            "PUT",
                            { summary, recommendation: rec1 },
                            "Draft saved.",
                          )
                        }
                      >
                        Save draft
                      </Go>
                    </div>
                    <div className="border-t border-line pt-3">
                      <Check
                        label="I understand that open discrepancies will be listed in my report."
                        checked={confirmOpen}
                        onChange={setConfirmOpen}
                      />
                      <div className="mt-2">
                        <TwoStep
                          label="Submit the report"
                          sure="Yes, submit — I cannot edit it after"
                          onYes={() =>
                            void submit.run(
                              `${B}/appointments/${appt}/report/submit`,
                              "POST",
                              { confirmOpenDiscrepancies: confirmOpen },
                              "Report submitted. Thank you.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
                <Notice msg={save.msg || submit.msg} err={save.err || submit.err} />
              </Panel>
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}

/* ---------- conflicts ---------- */
function ConflictTab() {
  const courses = useGet<unknown>(`${B}/my/courses`);
  const mine = useGet<unknown>(`${B}/my/conflicts`);
  const [courseId, setCourseId] = useState("");
  const [note, setNote] = useState("");
  const send = useAction(() => {
    mine.reload();
    courses.reload();
    setNote("");
    setCourseId("");
  });
  const cs = asArr<Rec>(courses.data).filter((c) => !bool(c.withdrawn));
  const rows = asArr<Rec>(mine.data);
  return (
    <div className="space-y-4">
      <Explain title="Declare a conflict early">
        If you know the trainer, taught on the course, or have any other reason you cannot judge it
        fairly, declare it. You will stop seeing that course straight away and the office will
        arrange another examiner. Only the examination office can lift a conflict.
      </Explain>
      <Panel title="Declare a conflict">
        <Pick
          label="Course"
          value={courseId}
          onChange={setCourseId}
          options={cs.map((c) => ({
            id: str(c.courseId),
            label: `${str(c.title)} (${pick(c, "programme")})`,
          }))}
          none="Choose a course…"
        />
        <Field
          label="What is the conflict?"
          value={note}
          onChange={setNote}
          area
          rows={4}
          max={2000}
          hint="At least 15 characters."
        />
        <TwoStep
          label="Declare the conflict"
          sure="Yes, withdraw me from this course"
          onYes={() => {
            if (courseId && note.trim().length >= 15)
              void send.run(
                `${B}/courses/${courseId}/conflict`,
                "POST",
                { note: note.trim() },
                "Declared. You no longer have access to this course.",
              );
          }}
        />
        {(!courseId || note.trim().length < 15) && (
          <p className="text-xs text-ink/60">
            Choose a course and write at least 15 characters before confirming.
          </p>
        )}
        <Notice msg={send.msg} err={send.err} />
      </Panel>
      <Panel title="My declared conflicts">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rows}
              empty="You have not declared any conflicts."
              title={(r) => pick(r, "courseTitle", "title") || "A course"}
              status={(r) => (r.liftedAt ? "lifted" : "active")}
              meta={(r) => [
                { k: "Declared", v: stampOf(r.createdAt) },
                { k: "Lifted", v: r.liftedAt ? stampOf(r.liftedAt) : "" },
              ]}
              body={(r) => <p className="text-ink/80">{pick(r, "note")}</p>}
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- what I have viewed ---------- */
function TrailTab() {
  const trail = useGet<unknown>(`${B}/trail?limit=100`);
  const rows = asArr<Rec>(trail.data, "rows", "items", "entries");
  const denied = rows.filter((r) => r.allowed === false);
  return (
    <div className="space-y-4">
      <Explain title="Why this exists">
        Every paper, script or mark you open is logged, and so is every attempt that was refused.
        This is the same log the examination office sees, so your access is open to checking by both
        sides.
      </Explain>
      <FigureRow>
        <Figure label="Entries" value={rows.length} />
        <Figure label="Refused" value={denied.length} tone={denied.length ? "warn" : "ok"} />
      </FigureRow>
      <Panel title="My activity">
        <Loaded q={trail}>
          {() => (
            <Timeline
              items={rows.map((r, i) => ({
                id: idOf(r) || String(i),
                at: str(r.at ?? r.createdAt),
                title: `${label(pick(r, "scope", "kind"))} — ${label(pick(r, "action"))}${r.allowed === false ? " (refused)" : ""}`,
                note: pick(r, "reason", "detail"),
                tone: r.allowed === false ? "warn" : "neutral",
              }))}
              empty="Nothing has been logged yet."
            />
          )}
        </Loaded>
      </Panel>
      {daysUntil(rows[0]?.at) !== null && (
        <p className="text-xs text-ink/55">
          Showing the latest {plural(rows.length, "entry", "entries")}.
        </p>
      )}
    </div>
  );
}

/* ---------- page ---------- */
export default function ExaminerPortal() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.examiner.tab", "appt");
  return (
    <PortalShell role="External examiner" links={links} userName={userName}>
      <PageHeader
        title="Examiner desk"
        intro="Your appointments, the papers and samples you review, discrepancies you raise, your report and what you have viewed."
      />
      <div className="mt-4">
        <PortalSection title="Examiner">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Examiner desk sections" />
          <TabPanel id={tab}>
            {tab === "appt" && <ApptTab />}
            {tab === "review" && <ReviewTab />}
            {tab === "disc" && <DiscTab />}
            {tab === "report" && <ReportTab />}
            {tab === "conf" && <ConflictTab />}
            {tab === "trail" && <TrailTab />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
