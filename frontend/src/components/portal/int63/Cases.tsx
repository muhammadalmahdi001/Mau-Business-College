// A63 INT — one integrity case from first evidence to a fair decision.
// Real routes (under /registry-int45): GET /confidential-cases, GET /confidential-cases/:id, GET|POST /cases/:id/evidence, GET /cases/:id/evidence/verify,
// POST /cases/:id/response-request, GET /cases/:id/responses, POST /cases/:id/explanation, POST /cases/:id/human-review, GET /cases/:id/human-reviews,
// GET /cases/:id/decision-readiness, GET|POST /cases/:id/remediation, POST /remediation/:id/decide, GET|POST /cases/:id/access, POST /cases/:id/access/revoke, GET /cases/:id/access-log.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  rec,
  str,
  toLocalInput,
  type Rec,
} from "../ui57";
import { PersonPicker, Timeline, useDirectory } from "../ui58";
import { Go, ItemList, NoteBox } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, FactList, iso } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { I } from "./intRoutes";

const EVIDENCE_KINDS = [
  { id: "submission", label: "The submitted work" },
  { id: "similarity_report", label: "A similarity report" },
  { id: "exam_log", label: "Exam activity log" },
  { id: "message", label: "A message" },
  { id: "witness_statement", label: "A witness statement" },
  { id: "file", label: "A file" },
  { id: "other", label: "Something else" },
];
const FINDINGS = [
  { id: "no_concern", label: "No concern" },
  { id: "concern_unproven", label: "A concern, but it cannot be proved" },
  { id: "concern_supported", label: "A concern supported by the evidence" },
];
const RECOMMENDATIONS = [
  { id: "dismiss", label: "Dismiss the case" },
  { id: "educational", label: "A learning response" },
  { id: "sanction", label: "A sanction" },
];
const REM_KINDS = [
  { id: "integrity_module", label: "Integrity module" },
  { id: "reflection_essay", label: "Reflection essay" },
  { id: "workshop", label: "Workshop" },
  { id: "resubmission", label: "Resubmit the work" },
  { id: "citation_practice", label: "Citation practice" },
  { id: "meeting", label: "Meeting with a tutor" },
];

/* ---------- the list ---------- */

export function CaseList({ onOpen }: { onOpen: (id: string) => void }) {
  const [mine, setMine] = useState("0");
  const q = useGet<unknown>(`${I.cases}?mine=${mine}`, [mine]);
  const rows = asArr<Rec>(rec(q.data).cases ?? q.data);
  return (
    <Section
      title="Cases I may see"
      note="Cases are confidential. Opening one is recorded in the access log."
    >
      <Segmented
        name="Which cases"
        value={mine}
        onChange={setMine}
        options={[
          { id: "0", label: "All I have access to" },
          { id: "1", label: "Ones I handle" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No cases to show."
            title={(r) => str(r.title ?? r.reference ?? r.id)}
            status={(r) => str(r.status)}
            meta={(r) => [
              { k: "Learner", v: str(r.studentName ?? r.student) },
              { k: "Course", v: str(r.courseTitle ?? r.course) },
              { k: "Opened", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
              { k: "Handler", v: str(r.handlerName ?? r.handler) },
            ]}
            actions={(r) => <Go onClick={() => onOpen(str(r.id))}>Open the case</Go>}
          />
        )}
      </Loaded>
    </Section>
  );
}

/* ---------- evidence ---------- */

function EvidenceBlock({ id }: { id: string }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(I.evidence(id), [n, id]);
  const ver = useResult<unknown>();
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("submission");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [src, setSrc] = useState("");
  const [auth, setAuth] = useState("");
  const rows = asArr<Rec>(rec(q.data).evidence ?? q.data);
  const problem =
    title.trim().length < 3
      ? "Give the item a title."
      : desc.trim().length < 10
        ? "Describe it in at least 10 letters."
        : auth.trim().length < 3
          ? "Say who allowed this evidence to be collected."
          : "";
  return (
    <div className="space-y-4">
      <Section
        title="Evidence on file"
        note="Each item is sealed when added. Checking the seals shows whether anything has been changed since."
        action={
          <Go busy={ver.busy} onClick={() => void ver.run(I.verifyEvidence(id))}>
            Check the seals
          </Go>
        }
      >
        {ver.err && (
          <p role="alert" className="text-sm text-red-700">
            {ver.err}
          </p>
        )}
        {ver.data !== null &&
          (rec(ver.data).intact === false || rec(ver.data).ok === false ? (
            <Banner tone="danger" title="Something has changed since this evidence was sealed">
              <ResultView data={ver.data} />
            </Banner>
          ) : (
            <Banner tone="ok">Every item matches its seal. Nothing has been altered.</Banner>
          ))}
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No evidence has been added yet."
              title={(r) => str(r.title)}
              status={(r) => words(str(r.kind))}
              meta={(r) => [
                { k: "Added", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                { k: "By", v: str(r.addedByName ?? r.addedBy) },
                { k: "Allowed by", v: str(r.authorisationRef) },
                { k: "Source", v: str(r.sourceRef) },
                { k: "Seal", v: str(r.hash).slice(0, 12) },
              ]}
              body={(r) => <p className="whitespace-pre-line">{str(r.description)}</p>}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Add evidence"
        note="Only add what you were authorised to collect. Evidence cannot be edited or removed afterwards."
        submit="Seal and add"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Rec = {
            kind,
            title: title.trim(),
            description: desc.trim(),
            authorisationRef: auth.trim(),
          };
          if (src.trim()) body.sourceRef = src.trim();
          if (await act.run(I.addEvidence(id), "POST", body, "Evidence sealed and added.")) {
            setTitle("");
            setDesc("");
            setSrc("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Add is off because: {problem}</p>}
        <Select label="What it is" value={kind} onChange={setKind} options={EVIDENCE_KINDS} />
        <Field label="Title" value={title} onChange={setTitle} max={200} required />
        <Field
          label="What it shows"
          value={desc}
          onChange={setDesc}
          area
          rows={4}
          max={4000}
          required
        />
        <Field
          label="Where it came from (optional)"
          value={src}
          onChange={setSrc}
          max={500}
          hint="A file name, a log reference or an address."
        />
        <Field
          label="Who allowed it to be collected"
          value={auth}
          onChange={setAuth}
          max={200}
          required
          hint="For example the case reference or the officer's name."
        />
      </FormCard>
    </div>
  );
}

/* ---------- the learner's side ---------- */

function ResponseBlock({ id, learner }: { id: string; learner: boolean }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(I.responses(id), [n, id]);
  const act = useAction(() => setN((x) => x + 1));
  const [ask, setAsk] = useState("");
  const [due, setDue] = useState(toLocalInput(new Date(Date.now() + 5 * 86_400_000)));
  const [say, setSay] = useState("");
  const rows = asArr<Rec>(rec(q.data).responses ?? rec(q.data).thread ?? q.data);
  const askProblem =
    ask.trim().length < 10
      ? "Write the question in at least 10 letters."
      : !due
        ? "Pick a date."
        : new Date(due).getTime() < Date.now()
          ? "The date must be in the future."
          : "";
  return (
    <div className="space-y-4">
      <Banner>A learner always gets the chance to explain before anything is decided.</Banner>
      <Section title="What has been asked and answered">
        <Loaded q={q}>
          {() => (
            <Timeline
              items={rows.map((r, i) => ({
                id: str(r.id) || String(i),
                at: str(r.createdAt),
                title:
                  str(r.kind) === "request"
                    ? "Staff asked for an explanation"
                    : "The learner explained",
                note: `${str(r.byName ?? r.authorName) ? `${str(r.byName ?? r.authorName)}: ` : ""}${str(r.body)}`,
                tone: str(r.kind) === "request" ? "warn" : "ok",
              }))}
              empty="Nothing has been asked yet."
            />
          )}
        </Loaded>
      </Section>
      {!learner && (
        <FormCard
          title="Ask the learner to explain"
          submit="Send the request"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!askProblem}
          onSubmit={async () => {
            if (
              await act.run(
                I.askResponse(id),
                "POST",
                { body: ask.trim(), dueAt: iso(due) },
                "Request sent.",
              )
            )
              setAsk("");
          }}
        >
          {askProblem && <p className="text-xs text-ink/60">Send is off because: {askProblem}</p>}
          <Field
            label="What you need explained"
            value={ask}
            onChange={setAsk}
            area
            rows={4}
            max={3000}
            required
          />
          <label className="block text-sm font-medium">
            Reply by
            <input
              type="datetime-local"
              className="input mt-1 block"
              min={toLocalInput(new Date())}
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </label>
        </FormCard>
      )}
      {learner && (
        <FormCard
          title="My explanation"
          note="Tell your side in your own words. You can add to it later."
          submit="Send my explanation"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={say.trim().length < 20}
          onSubmit={async () => {
            if (
              await act.run(
                I.explain(id),
                "POST",
                { body: say.trim() },
                "Your explanation was sent.",
              )
            )
              setSay("");
          }}
        >
          {say.trim().length < 20 && (
            <p className="text-xs text-ink/60">Send is off until you write at least 20 letters.</p>
          )}
          <Field
            label="What happened"
            value={say}
            onChange={setSay}
            area
            rows={8}
            max={8000}
            required
          />
        </FormCard>
      )}
    </div>
  );
}

/* ---------- a person decides, not a tool ---------- */

function ReviewBlock({ id }: { id: string }) {
  const [n, setN] = useState(0);
  const ready = useGet<unknown>(I.readiness(id), [n, id]);
  const list = useGet<unknown>(I.reviews(id), [n, id]);
  const act = useAction(() => setN((x) => x + 1));
  const [finding, setFinding] = useState("");
  const [rec2, setRec2] = useState("");
  const [note, setNote] = useState("");
  const [ev, setEv] = useState(false);
  const [rv, setRv] = useState(false);
  const r = rec(ready.data);
  const blockers = asArr<string>(r.blockers ?? r.missing ?? r.problems);
  const reviews = asArr<Rec>(rec(list.data).reviews ?? list.data);
  const problem = !finding
    ? "Choose a finding."
    : !rec2
      ? "Choose a recommendation."
      : note.trim().length < 20
        ? "Explain your reasoning in at least 20 letters."
        : !ev
          ? "Confirm that you looked at the evidence."
          : !rv
            ? "Confirm that you read the learner's response."
            : "";
  return (
    <div className="space-y-4">
      <Section title="Is the case ready for a decision?">
        <Loaded q={ready}>
          {() => (
            <div className="space-y-2">
              {r.ready === true ? (
                <Banner tone="ok">Everything needed for a fair decision is in place.</Banner>
              ) : (
                <Banner tone="warn" title="Not ready yet">
                  <ul className="list-disc pl-5">
                    {blockers.length ? (
                      blockers.map((b) => <li key={b}>{words(b)}</li>)
                    ) : (
                      <li>Some steps are still missing.</li>
                    )}
                  </ul>
                </Banner>
              )}
              <FactList data={r} skip={["ready", "blockers", "missing", "problems"]} />
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Reviews so far">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={reviews}
              empty="Nobody has recorded a review yet."
              title={(x) => words(str(x.finding))}
              status={(x) => words(str(x.recommendation))}
              meta={(x) => [
                { k: "By", v: str(x.reviewerName ?? x.reviewer) },
                { k: "When", v: str(x.createdAt) ? when(str(x.createdAt)) : "" },
                { k: "Looked at evidence", v: x.evidenceReviewed ? "Yes" : "No" },
                { k: "Read response", v: x.responseReviewed ? "Yes" : "No" },
              ]}
              body={(x) => <p className="whitespace-pre-line">{str(x.note)}</p>}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Record your review"
        note="A tool can raise a concern, but only a person can decide. State what you found and why."
        submit="Record the review"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              I.recordReview(id),
              "POST",
              {
                finding,
                recommendation: rec2,
                note: note.trim(),
                evidenceReviewed: ev,
                responseReviewed: rv,
              },
              "Review recorded.",
            )
          )
            setNote("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Record is off because: {problem}</p>}
        <Select
          label="What you found"
          value={finding}
          onChange={setFinding}
          none="Choose…"
          options={FINDINGS}
        />
        <Select
          label="What you recommend"
          value={rec2}
          onChange={setRec2}
          none="Choose…"
          options={RECOMMENDATIONS}
        />
        <Field
          label="Your reasoning"
          value={note}
          onChange={setNote}
          area
          rows={6}
          max={4000}
          required
        />
        <Check label="I looked at all the evidence on file" checked={ev} onChange={setEv} />
        <Check label="I read the learner's response" checked={rv} onChange={setRv} />
      </FormCard>
    </div>
  );
}

/* ---------- learning instead of punishing ---------- */

function RemediationBlock({ id }: { id: string }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(I.remediation(id), [n, id]);
  const act = useAction(() => setN((x) => x + 1));
  const [kind, setKind] = useState("integrity_module");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(toLocalInput(new Date(Date.now() + 14 * 86_400_000)));
  const rows = asArr<Rec>(rec(q.data).remediation ?? rec(q.data).items ?? q.data);
  const problem =
    title.trim().length < 3
      ? "Name what the learner must do."
      : !due
        ? "Pick a date."
        : new Date(due).getTime() < Date.now()
          ? "The date must be in the future."
          : "";
  return (
    <div className="space-y-4">
      <Section title="What the learner must do to put it right">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing has been assigned."
              title={(r) => str(r.title)}
              status={(r) => str(r.status)}
              tone={(r) =>
                str(r.status) === "assigned" &&
                str(r.dueAt) &&
                new Date(str(r.dueAt)).getTime() < Date.now()
                  ? "danger"
                  : undefined
              }
              meta={(r) => [
                { k: "Kind", v: words(str(r.kind)) },
                { k: "Due", v: str(r.dueAt) ? when(str(r.dueAt)) : "" },
                { k: "Submitted", v: str(r.submittedAt) ? when(str(r.submittedAt)) : "" },
              ]}
              body={(r) =>
                r.evidence ? (
                  <p className="whitespace-pre-line">The learner wrote: {str(r.evidence)}</p>
                ) : null
              }
              actions={(r) =>
                str(r.status) === "submitted" ? (
                  <div className="flex flex-wrap items-start gap-2">
                    <Go
                      onClick={() =>
                        void act.run(
                          I.decideRemediation(str(r.id)),
                          "POST",
                          { to: "verified" },
                          "Marked as done.",
                        )
                      }
                    >
                      Accept it
                    </Go>
                    <NoteBox
                      labelText="Why it needs more work"
                      submit="Send it back"
                      min={5}
                      onSubmit={async (note) => {
                        await act.run(
                          I.decideRemediation(str(r.id)),
                          "POST",
                          { to: "assigned", note },
                          "Sent back to the learner.",
                        );
                      }}
                    />
                  </div>
                ) : str(r.status) === "assigned" ? (
                  <NoteBox
                    labelText="Why it is waived"
                    submit="Waive it"
                    min={10}
                    onSubmit={async (note) => {
                      await act.run(
                        I.decideRemediation(str(r.id)),
                        "POST",
                        { to: "waived", note },
                        "Waived.",
                      );
                    }}
                  />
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
        title="Assign something"
        submit="Assign it"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              I.assignRemediation(id),
              "POST",
              { kind, title: title.trim(), dueAt: iso(due) },
              "Assigned.",
            )
          )
            setTitle("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Assign is off because: {problem}</p>}
        <Select label="Kind" value={kind} onChange={setKind} options={REM_KINDS} />
        <Field
          label="What exactly"
          value={title}
          onChange={setTitle}
          max={200}
          required
          placeholder="Write a 500-word reflection on referencing"
        />
        <label className="block text-sm font-medium">
          Due by
          <input
            type="datetime-local"
            className="input mt-1 block"
            min={toLocalInput(new Date())}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
      </FormCard>
    </div>
  );
}

/* ---------- who may open the case ---------- */

function AccessBlock({ id }: { id: string }) {
  const dir = useDirectory();
  const [n, setN] = useState(0);
  const grants = useGet<unknown>(I.access(id), [n, id]);
  const log = useGet<unknown>(`${I.accessLog(id)}?limit=50`, [n, id]);
  const act = useAction(() => setN((x) => x + 1));
  const [user, setUser] = useState("");
  const [why, setWhy] = useState("");
  const rows = asArr<Rec>(rec(grants.data).grants ?? grants.data);
  const entries = asArr<Rec>(rec(log.data).log ?? rec(log.data).entries ?? log.data);
  const problem = !user
    ? "Choose the person."
    : why.trim().length < 10
      ? "Give a reason of at least 10 letters."
      : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="Keep it small">
        Only people who need the case to do their job should see it. Every grant and every opening
        is recorded.
      </Banner>
      <Section title="People who may open this case">
        <Loaded q={grants}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nobody has been given extra access."
              title={(r) => str(r.userName ?? r.name ?? r.userId)}
              meta={(r) => [
                { k: "Role", v: words(str(r.role)) },
                { k: "Why", v: str(r.reason) },
                { k: "Given", v: str(r.createdAt) ? when(str(r.createdAt)) : "" },
                { k: "By", v: str(r.grantedByName ?? r.grantedBy) },
              ]}
              actions={(r) => (
                <TwoStep
                  danger
                  label="Take access away"
                  sure="Yes, revoke"
                  onYes={() =>
                    void act.run(I.revoke(id), "POST", { userId: str(r.userId) }, "Access removed.")
                  }
                />
              )}
            />
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Give someone access"
        submit="Give access"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              I.grant(id),
              "POST",
              { userId: user, reason: why.trim() },
              "Access given.",
            )
          ) {
            setUser("");
            setWhy("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Give access is off because: {problem}</p>}
        <PersonPicker
          labelText="Who"
          value={user}
          onChange={setUser}
          people={dir.people}
          ok={dir.ok}
          roles={[
            "REGISTRAR",
            "EXAMINATION_OFFICER",
            "QA_OFFICER",
            "PRINCIPAL",
            "DEPUTY_PRINCIPAL",
            "DEPARTMENT_HEAD",
            "TRAINER",
            "AUDITOR",
          ]}
        />
        <Field
          label="Why they need it"
          value={why}
          onChange={setWhy}
          area
          rows={2}
          max={500}
          required
        />
      </FormCard>
      <Section title="Who has opened it">
        <Loaded q={log}>
          {() =>
            entries.length ? (
              <AutoTable rows={entries} caption="Who opened the case" max={20} />
            ) : (
              <p className="text-sm text-ink/60">Nobody has opened it yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- one case ---------- */

export function CaseWorkspace({
  id,
  learner = false,
  onClose,
}: {
  id: string;
  learner?: boolean;
  onClose: () => void;
}) {
  const q = useGet<unknown>(I.case(id), [id]);
  const [tab, setTab] = useState("evidence");
  const o = rec(q.data);
  const tabs = learner
    ? [{ id: "response", label: "My explanation" }]
    : [
        { id: "evidence", label: "Evidence" },
        { id: "response", label: "The learner's side" },
        { id: "review", label: "Decision" },
        { id: "remediation", label: "Putting it right" },
        { id: "access", label: "Who can see it" },
      ];
  const active = learner ? "response" : tab;
  return (
    <div className="space-y-4">
      <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
        Back to the list of cases
      </button>
      <Loaded q={q}>
        {() => (
          <Section
            title={str(o.title ?? o.reference) || "Case"}
            note={str(o.summary ?? o.description)}
          >
            <Stats>
              <Stat label="Status" value={words(str(o.status)) || "—"} />
              <Stat label="Learner" value={str(o.studentName ?? o.student) || "—"} />
              <Stat label="Opened" value={o.createdAt ? when(str(o.createdAt)) : "—"} />
              <Stat label="Handler" value={str(o.handlerName ?? o.handler) || "—"} />
            </Stats>
            <FactList
              data={o}
              skip={[
                "title",
                "reference",
                "summary",
                "description",
                "status",
                "studentName",
                "student",
                "createdAt",
                "handlerName",
                "handler",
              ]}
            />
          </Section>
        )}
      </Loaded>
      {!learner && (
        <div role="tablist" aria-label="Case sections" className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active === t.id}
              className={`min-h-[44px] border px-3 text-sm ${active === t.id ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {active === "evidence" && <EvidenceBlock id={id} />}
      {active === "response" && <ResponseBlock id={id} learner={learner} />}
      {active === "review" && <ReviewBlock id={id} />}
      {active === "remediation" && <RemediationBlock id={id} />}
      {active === "access" && <AccessBlock id={id} />}
    </div>
  );
}

export function CasesPanel() {
  const [open, setOpen] = useState("");
  return open ? (
    <CaseWorkspace id={open} onClose={() => setOpen("")} />
  ) : (
    <CaseList onOpen={setOpen} />
  );
}
