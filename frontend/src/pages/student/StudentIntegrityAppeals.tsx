// A52 — integrity and appeals in one place: my appeals and cases, filing a new appeal (with a deadline check and evidence), the integrity policy to acknowledge, and exam-room alternatives.
// Every call is a real route: /appeals, /registry-apl40, /registry-int45, /registry-int46. Nothing here asks the student for an ID.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import {
  Facts,
  FileUpload,
  Pick,
  Records,
  asRows,
  toOpts,
  type Opt,
  type Rec,
} from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

type Result = { assessment: { id?: string; title: string; type: string }; score: number | null };
type Course = { courseId: string; title: string };
type Card = { id: string; title: string; mine: { graded: boolean } | null };
type Check = { eligible: boolean; problems: string[]; deadline: unknown };
const TABS = [
  { id: "mine", label: "My appeals" },
  { id: "file", label: "File an appeal" },
  { id: "policy", label: "Integrity policy" },
  { id: "alt", label: "Exam alternatives" },
];
const KINDS: Opt[] = [
  { id: "exam", label: "A published exam or test result" },
  { id: "assignment", label: "A marked assignment" },
  { id: "fee", label: "A fee decision" },
  { id: "admission", label: "An admission decision" },
  { id: "credit_transfer", label: "A credit transfer decision" },
  { id: "rpl", label: "A recognition of prior learning decision" },
  { id: "disciplinary", label: "A disciplinary decision" },
];
const ACK = "I have read and understood the academic integrity policy.";

function Mine() {
  const appeals = useGet<Rec[]>("/appeals/mine");
  const cases = useGet<unknown>("/registry-apl40/cases/mine");
  const [open, setOpen] = useState("");
  const ev = useGet<unknown>(open ? `/registry-apl40/evidence/${open}` : null, [open]);
  const act = useAction(() => ev.reload());
  return (
    <>
      <PortalSection title="Appeals I have filed">
        <Notice msg={act.msg} err={act.err} />
        <Loaded q={appeals}>
          {(a) => (
            <Records
              rows={a}
              skip={[
                "studentId",
                "assessmentId",
                "assignmentId",
                "submissionId",
                "decidedById",
                "evidenceUrl",
              ]}
              empty={<p className="text-sm text-ink/70">You have not filed an appeal.</p>}
              actions={(r) => (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setOpen(open === String(r.id) ? "" : String(r.id))}
                >
                  {open === String(r.id) ? "Hide evidence" : "Evidence"}
                </button>
              )}
            />
          )}
        </Loaded>
        {open && (
          <div className="mt-3 border-t border-line pt-3">
            <h3 className="font-medium">Evidence for this appeal</h3>
            <Loaded q={ev}>
              {(d) => (
                <Records
                  rows={asRows(d, "items").length ? asRows(d, "items") : asRows(d)}
                  skip={["url"]}
                  empty={<p className="text-sm text-ink/70">No evidence added yet.</p>}
                />
              )}
            </Loaded>
            <div className="mt-2 max-w-md">
              <FileUpload
                label="Add a file (photo, PDF or document, up to 10 MB)"
                onDone={(f, file) =>
                  void act.run(
                    `/registry-apl40/evidence/${open}`,
                    "POST",
                    {
                      fileName: f.name ?? file.name,
                      url: f.url ?? "",
                      mimeType: f.mimeType ?? file.type,
                      size: f.sizeBytes ?? file.size,
                    },
                    "Evidence added.",
                  )
                }
              />
            </div>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Review cases on my appeals">
        <Loaded q={cases}>
          {(c) => (
            <Records
              rows={asRows(c, "cases").length ? asRows(c, "cases") : asRows(c)}
              empty={<p className="text-sm text-ink/70">No review has been assigned yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function FileAppeal({ onFiled }: { onFiled: () => void }) {
  const [kind, setKind] = useState("exam");
  const [target, setTarget] = useState("");
  const [course, setCourse] = useState("");
  const [reason, setReason] = useState("");
  const [url, setUrl] = useState("");
  const results = useGet<Result[]>(kind === "exam" ? "/me/results" : null, [kind]);
  const courses = useGet<Course[]>(kind === "assignment" ? "/me/courses" : null, [kind]);
  const cards = useGet<Card[]>(
    kind === "assignment" && course ? `/assignments/course/${course}` : null,
    [kind, course],
  );
  const check = useGet<Check>(
    target
      ? `/registry-apl40/eligibility/${kind === "exam" ? "assessment" : "assignment"}/${target}`
      : null,
    [kind, target],
  );
  const act = useAction(onFiled);
  const result = kind === "exam" || kind === "assignment";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body =
      kind === "exam"
        ? { assessmentId: target, reason }
        : kind === "assignment"
          ? { assignmentId: target, reason }
          : { type: kind, reason };
    const ok = await act.run(
      kind === "exam"
        ? "/appeals/exam"
        : kind === "assignment"
          ? "/appeals/assignment"
          : "/appeals",
      "POST",
      { ...body, ...(url ? { evidenceUrl: url } : {}) },
      "Appeal filed. You will be told the outcome here and by notification.",
    );
    if (ok) {
      setReason("");
      setUrl("");
      setTarget("");
    }
  };
  const examOpts = (results.data ?? [])
    .filter((r) => r.assessment.id)
    .map((r) => ({
      id: r.assessment.id!,
      label: `${r.assessment.title}${r.score !== null ? ` · scored ${r.score}` : ""}`,
    }));
  const asgOpts = (cards.data ?? [])
    .filter((c) => c.mine?.graded)
    .map((c) => ({ id: c.id, label: c.title }));
  return (
    <PortalSection title="File an appeal">
      <form onSubmit={submit} className="max-w-2xl space-y-3" aria-label="File an appeal">
        <Pick
          label="What is the appeal about?"
          required
          value={kind}
          onChange={(v) => {
            setKind(v);
            setTarget("");
            setCourse("");
          }}
          options={KINDS}
          none="Choose…"
        />
        {kind === "exam" && (
          <Pick
            label="Which result?"
            required
            value={target}
            onChange={setTarget}
            options={examOpts}
            hint={
              results.busy
                ? "Loading your results…"
                : examOpts.length === 0
                  ? "No published results yet."
                  : "Only published results can be appealed."
            }
          />
        )}
        {kind === "assignment" && (
          <>
            <Pick
              label="Course"
              required
              value={course}
              onChange={(v) => {
                setCourse(v);
                setTarget("");
              }}
              options={(courses.data ?? []).map((c) => ({ id: c.courseId, label: c.title }))}
            />
            {course && (
              <Pick
                label="Which marked assignment?"
                required
                value={target}
                onChange={setTarget}
                options={asgOpts}
                hint={asgOpts.length === 0 ? "No marked assignments in this course." : undefined}
              />
            )}
          </>
        )}
        {result && target && (
          <Loaded q={check}>
            {(c) => (
              <div
                className={`border p-3 text-sm ${c.eligible ? "border-green-700" : "border-amber-700"}`}
                role="status"
              >
                <p className="font-medium">
                  {c.eligible ? "You can appeal this." : "This cannot be appealed yet:"}
                </p>
                {c.problems.length > 0 && (
                  <ul className="list-disc pl-5">
                    {c.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-2">
                  <Facts data={c.deadline} />
                </div>
              </div>
            )}
          </Loaded>
        )}
        <Row
          label="Why do you think the decision is wrong?"
          hint="At least 10 characters. Say what you expected and what happened."
        >
          {(id) => (
            <textarea
              id={id}
              className="input w-full"
              rows={5}
              required
              minLength={10}
              maxLength={4000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Row>
        <Row
          label="Link to supporting evidence (optional)"
          hint="You can also add files after filing, from My appeals."
        >
          {(id) => (
            <input
              id={id}
              type="url"
              className="input w-full"
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          )}
        </Row>
        <Notice msg={act.msg} err={act.err} />
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || (result && !target)}
        >
          File appeal
        </button>
      </form>
    </PortalSection>
  );
}

type Policy = { id: string; title: string; version: number; summary?: string };
function PolicyTab() {
  const list = useGet<Policy[]>("/registry-int45/policies");
  const pending = useGet<unknown>("/registry-int45/policy-acknowledgements/pending");
  const mine = useGet<unknown>("/registry-int45/policy-acknowledgements/mine");
  const [sel, setSel] = useState("");
  const doc = useGet<Rec>(sel ? `/registry-int45/policies/${sel}` : null, [sel]);
  const [typed, setTyped] = useState("");
  const act = useAction(() => {
    pending.reload();
    mine.reload();
  });
  return (
    <>
      <PortalSection title="Academic integrity policy">
        <Loaded q={list}>
          {(ps) =>
            ps.length === 0 ? (
              <p className="text-sm text-ink/70">No policy has been published.</p>
            ) : (
              <>
                <Pick
                  label="Choose a policy to read"
                  value={sel}
                  onChange={setSel}
                  options={ps.map((p) => ({
                    id: p.id,
                    label: `${p.title} (version ${p.version})`,
                  }))}
                />
                {sel && (
                  <Loaded q={doc}>
                    {(d) => (
                      <article className="mt-3 border border-line p-3 text-sm">
                        <h3 className="font-display text-lg">{String(d.title ?? "")}</h3>
                        <div className="mt-2 whitespace-pre-wrap">
                          {String(d.body ?? d.content ?? d.summary ?? "")}
                        </div>
                      </article>
                    )}
                  </Loaded>
                )}
              </>
            )
          }
        </Loaded>
      </PortalSection>
      <PortalSection title="Needs your acknowledgement">
        <Loaded q={pending}>
          {(p) => {
            const rows = asRows(p, "policies").length ? asRows(p, "policies") : asRows(p);
            return rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nothing is waiting for you.</p>
            ) : (
              <>
                <Records
                  rows={rows}
                  actions={(r) => (
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setSel(String(r.id))}
                    >
                      Read it
                    </button>
                  )}
                />
                <form
                  className="mt-3 max-w-xl space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!sel) return;
                    if (
                      await act.run(
                        `/registry-int45/policies/${sel}/acknowledge`,
                        "POST",
                        { statement: typed },
                        "Thank you. Your acknowledgement is recorded.",
                      )
                    )
                      setTyped("");
                  }}
                >
                  <Row label="Type this sentence exactly to acknowledge" hint={ACK}>
                    {(id) => (
                      <input
                        id={id}
                        className="input w-full"
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                      />
                    )}
                  </Row>
                  <p className="text-xs text-ink/60">
                    Read the policy first (use “Read it”), then type the sentence.{" "}
                    {sel ? "" : "Choose a policy above."}
                  </p>
                  <Notice msg={act.msg} err={act.err} />
                  <button
                    className="btn-primary disabled:opacity-50"
                    disabled={act.busy || !sel || typed.trim().length < 10}
                  >
                    I acknowledge
                  </button>
                </form>
              </>
            );
          }}
        </Loaded>
      </PortalSection>
      <PortalSection title="What I have acknowledged">
        <Loaded q={mine}>
          {(m) => (
            <Records
              rows={asRows(m)}
              skip={["statement", "policyId"]}
              empty={<p className="text-sm text-ink/70">No acknowledgements yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

type Alt = { id: string; assessmentId?: string };
function Alternatives() {
  const mine = useGet<Alt[]>("/registry-int46/proctoring-alternatives/mine");
  const kinds = useGet<unknown>("/registry-int46/proctoring-alternative-kinds");
  const results = useGet<Result[]>("/me/results");
  const cal = useGet<Rec[]>("/exams/calendar/mine");
  const [aid, setAid] = useState("");
  const [kind, setKind] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction(mine.reload);
  const kindOpts: Opt[] = toOpts(kinds.data, "kinds");
  const seen = new Set<string>();
  const exams: Opt[] = [
    ...(cal.data ?? []).map((c) => ({
      id: String(c.assessmentId),
      label: `${String(c.title)} · ${String(c.courseTitle ?? "")}`,
    })),
    ...(results.data ?? [])
      .filter((r) => r.assessment.id)
      .map((r) => ({ id: r.assessment.id!, label: r.assessment.title })),
  ].filter((o) => o.id && !seen.has(o.id) && seen.add(o.id));
  return (
    <>
      <PortalSection title="Ask for another way to sit a proctored exam">
        <p className="mb-2 max-w-2xl text-sm text-ink/70">
          If camera monitoring is a problem for you (disability, no camera, poor connection), ask
          the exam office for an alternative such as a supervised room or extra time.
        </p>
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `/registry-int46/proctoring-alternatives/${aid}/request`,
                "POST",
                { reason, ...(kind ? { kind } : {}) },
                "Request sent. The exam office will decide.",
              )
            ) {
              setReason("");
              setAid("");
            }
          }}
        >
          <Pick
            label="Which exam?"
            required
            value={aid}
            onChange={setAid}
            options={exams}
            hint={exams.length === 0 ? "No exams found for you yet." : undefined}
          />
          {kindOpts.length > 0 && (
            <Pick
              label="What would help (optional)"
              value={kind}
              onChange={setKind}
              options={kindOpts}
              none="No preference"
            />
          )}
          <Row label="Why do you need this?">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !aid || !reason.trim()}
          >
            Send request
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My requests">
        <Loaded q={mine}>
          {(m) => (
            <Records
              rows={m as unknown as Rec[]}
              skip={["assessmentId"]}
              empty={<p className="text-sm text-ink/70">No requests yet.</p>}
              actions={(r) =>
                String(r.status) === "pending" || String(r.status) === "requested" ? (
                  <button
                    type="button"
                    className="text-sm text-red-800 underline"
                    onClick={async () =>
                      (await confirmAction("Withdraw this request?")) &&
                      void act.run(
                        `/registry-int46/proctoring-alternatives/${String(r.id)}/withdraw`,
                        "PUT",
                        undefined,
                        "Request withdrawn.",
                      )
                    }
                  >
                    Withdraw
                  </button>
                ) : null
              }
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

export default function StudentIntegrityAppeals() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("mine");
  const [n, setN] = useState(0);
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Integrity and appeals</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Appeal a result or decision, follow the review, read and acknowledge the integrity policy,
        and ask for a different way to sit a monitored exam.
      </p>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Integrity and appeals" />
      </div>
      <TabPanel id={tab}>
        {tab === "mine" && <Mine key={n} />}
        {tab === "file" && <FileAppeal onFiled={() => setN((x) => x + 1)} />}
        {tab === "policy" && <PolicyTab />}
        {tab === "alt" && <Alternatives />}
      </TabPanel>
      <RelatedTools area="appeals" />
    </PortalShell>
  );
}
