// A61 QA020-QA026 — peer and quality reviews of teaching material: ask a colleague to review something, work through the reviews waiting for you, and keep an eye on the ones that are late.
// Real routes (under /registry-qa): POST /reviews, GET /reviews/mine|eligible|overdue|deadlines, POST /reviews/:id/reassign|withdraw, PUT /reviews/:id/due, POST /reviews/deadlines/sweep,
// POST /reviews/:id/moderation|rubric|resource|accessibility|policy, GET /assignments/:id/guide-moderation, GET /assignments/:id/rubric-review, GET /resources/:id/quality.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep, useCall } from "../ui56";
import { Banner, DateTimeField, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList, Panel, Tally, idOf, stampOf, useTeachingCourses } from "../ui59";
import { Aside, FormCard, RowGrid, Select } from "../ui60";
import {
  Choose1,
  FactList,
  YesNoList,
  fullAnswers,
  iso,
  nice,
  rowsIn,
  tx,
  useAssessmentOptions,
  useCourseList,
  type Item,
} from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";

export const QA = "/registry-qa";

/** What each kind of review asks, in the words the server checks (a34-qa-rules). */
export const KINDS: Record<
  string,
  { label: string; subject: string[]; items: string[]; route: string; findings?: boolean }
> = {
  moderation: {
    label: "Marking-guide moderation",
    subject: ["marking_guide"],
    items: [
      "covers_all_outcomes",
      "marks_sum_to_total",
      "model_answers_clear",
      "alternative_answers_considered",
      "consistent_with_rubric",
    ],
    route: "moderation",
  },
  rubric: {
    label: "Rubric review",
    subject: ["rubric"],
    items: [
      "criteria_observable",
      "levels_distinct",
      "weights_balanced",
      "aligned_to_outcomes",
      "understandable_to_learners",
    ],
    route: "rubric",
  },
  resource_quality: {
    label: "Learning-resource quality review",
    subject: ["lesson", "library_resource"],
    items: ["accurate", "current", "copyright_cleared", "aligned_to_outcomes", "well_structured"],
    route: "resource",
  },
  accessibility: {
    label: "Accessibility review",
    subject: ["lesson", "library_resource", "question", "assessment"],
    items: [
      "text_alternatives",
      "readable_structure",
      "contrast_and_colour",
      "captions_or_transcripts",
      "keyboard_and_screen_reader",
    ],
    route: "accessibility",
    findings: true,
  },
  integrity_policy: {
    label: "Academic-integrity policy review",
    subject: ["policy"],
    items: [
      "definitions_clear",
      "penalties_proportionate",
      "appeals_route_stated",
      "evidence_standard_stated",
      "consistent_with_regulator",
    ],
    route: "policy",
  },
};
const itemsOf = (kind: string): Item[] =>
  (KINDS[kind]?.items ?? []).map((id) => ({ id, label: nice(id) }));
const SEVERITY = [
  { id: "minor", label: "Minor" },
  { id: "major", label: "Major" },
  { id: "blocker", label: "Blocker — must be fixed" },
];

/* ---------- doing a review ---------- */
function ReviewForm({ r, onDone }: { r: Rec; onDone: () => void }) {
  const kind = str(r.kind);
  const def = KINDS[kind];
  const [ans, setAns] = useState<Record<string, boolean | undefined>>({});
  const [note, setNote] = useState("");
  const [finds, setFinds] = useState<Record<string, string>[]>([]);
  const act = useAction(onDone);
  const pack = useGet<unknown>(
    kind === "moderation"
      ? `${QA}/assignments/${str(r.subjectId)}/guide-moderation`
      : kind === "rubric"
        ? `${QA}/assignments/${str(r.subjectId)}/rubric-review`
        : kind === "resource_quality"
          ? `${QA}/resources/${str(r.subjectId)}/quality?subjectType=${str(r.subjectType)}`
          : null,
    [idOf(r)],
  );
  if (!def)
    return (
      <Banner>This kind of review ({words(kind)}) is completed in the Quality Reviews desk.</Banner>
    );
  const items = itemsOf(kind);
  const done = fullAnswers(items, ans);
  const failed = items.filter((i) => ans[i.id] === false);
  const needNote = failed.length > 0 && note.trim().length < 10;
  const goodFinds = finds.filter((f) => f.item.trim());
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {pack.data !== null && (
        <details className="border border-line bg-cream/40 p-2 text-sm">
          <summary className="cursor-pointer font-medium">What you are reviewing</summary>
          <div className="mt-2">
            <FactList data={rec(pack.data).summary ?? pack.data} />
          </div>
        </details>
      )}
      <YesNoList
        legend="Does it meet each point?"
        items={items}
        value={ans}
        onChange={setAns}
        yes="Meets it"
        no="Does not"
      />
      {def.findings && (
        <RowGrid
          label="Problems found (optional)"
          hint="Each problem is tracked until it is fixed or accepted."
          rows={finds}
          onChange={setFinds}
          blank={{ item: "", severity: "minor", detail: "" }}
          max={50}
          addLabel="Add a problem"
          columns={[
            { key: "item", head: "Where / what" },
            { key: "severity", head: "How serious", type: "select", options: SEVERITY },
            { key: "detail", head: "Detail" },
          ]}
        />
      )}
      <Field
        label={failed.length ? "Explain what must change" : "Note (optional)"}
        area
        rows={2}
        value={note}
        onChange={setNote}
        max={1000}
        hint={failed.length ? "At least 10 characters." : undefined}
      />
      <Go
        busy={act.busy}
        disabled={!done || needNote}
        onClick={() =>
          done &&
          act.run(
            `${QA}/reviews/${idOf(r)}/${def.route}`,
            "POST",
            {
              checklist: done,
              note: note.trim() || null,
              ...(def.findings
                ? {
                    findings: goodFinds.map((f) => ({
                      item: f.item.trim(),
                      severity: f.severity || "minor",
                      ...(f.detail?.trim() ? { detail: f.detail.trim() } : {}),
                    })),
                  }
                : {}),
            },
            "Review submitted.",
          )
        }
      >
        Submit my review
      </Go>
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
    </div>
  );
}

function Mine() {
  const q = useGet<unknown>(`${QA}/reviews/mine`);
  const [open, setOpen] = useState("");
  const rows = rowsIn(q.data, "reviews", "items");
  return (
    <Panel
      title="Waiting for my review"
      note="Open a review to see what is being reviewed and answer the checklist."
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Nothing is waiting for you."
            title={(r) =>
              tx(r, "title", "subjectTitle") || KINDS[str(r.kind)]?.label || words(str(r.kind))
            }
            status={(r) => tx(r, "status")}
            meta={(r) => [
              { k: "Kind", v: KINDS[str(r.kind)]?.label ?? words(str(r.kind)) },
              { k: "About", v: words(str(r.subjectType)) },
              { k: "Asked", v: stampOf(r.createdAt) },
              { k: "Due", v: stampOf(r.dueAt) },
            ]}
            tone={(r) =>
              typeof r.dueAt === "string" && new Date(r.dueAt).getTime() < Date.now()
                ? "warn"
                : undefined
            }
            actions={(r) => (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
              >
                {open === idOf(r) ? "Close" : "Do this review"}
              </button>
            )}
            body={(r) =>
              open === idOf(r) ? (
                <ReviewForm
                  r={r}
                  onDone={() => {
                    setOpen("");
                    q.reload();
                  }}
                />
              ) : null
            }
          />
        )}
      </Loaded>
    </Panel>
  );
}

/* ---------- asking for a review ---------- */
const SUBJECTS: Record<string, string> = {
  course: "A course",
  assessment: "An assessment",
  marking_guide: "A marking guide (of an assignment)",
  rubric: "A rubric (of an assignment)",
  policy: "A policy",
};
function Ask() {
  const [kind, setKind] = useState("moderation");
  const def = KINDS[kind];
  const [subjectType, setSubjectType] = useState(def.subject[0]);
  const [subjectId, setSubjectId] = useState("");
  const [who, setWho] = useState("");
  const [due, setDue] = useState("");
  const courses = useCourseList();
  const assess = useAssessmentOptions();
  const teach = useTeachingCourses();
  const dir = useDirectory();
  const eligible = useGet<unknown>(
    subjectId
      ? `${QA}/reviews/eligible?kind=${kind}&subjectType=${subjectType}&subjectId=${subjectId}`
      : null,
    [kind, subjectType, subjectId],
  );
  const ok = rowsIn(eligible.data, "reviewers", "eligible", "people");
  const okIds = ok.map((p) => str(p.id ?? p.userId));
  const act = useAction();
  const assignments = teach.courses.flatMap((c) =>
    c.assignments.map((a) => ({ id: a.id, label: `${c.title} · ${a.title}` })),
  );
  const subjectOpts =
    subjectType === "course"
      ? courses.options
      : subjectType === "assessment"
        ? assess.options
        : subjectType === "marking_guide" || subjectType === "rubric"
          ? assignments
          : [];
  return (
    <FormCard
      title="Ask a colleague to review"
      note="The server checks that the reviewer is allowed to do this kind of review and is not its author."
      submit="Send the request"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!subjectId || !who}
      onSubmit={async () => {
        if (
          await act.run(
            `${QA}/reviews`,
            "POST",
            { kind, subjectType, subjectId, reviewerId: who, dueAt: iso(due) },
            "Review requested.",
          )
        ) {
          setWho("");
          setDue("");
        }
      }}
    >
      <Select
        label="Kind of review"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setSubjectType(KINDS[k].subject[0]);
          setSubjectId("");
          setWho("");
        }}
        options={Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label }))}
      />
      {def.subject.length > 1 && (
        <Select
          label="What is being reviewed"
          value={subjectType}
          onChange={(v) => {
            setSubjectType(v);
            setSubjectId("");
          }}
          options={def.subject.map((s) => ({ id: s, label: words(s) }))}
        />
      )}
      {subjectOpts.length ? (
        <Choose1
          label={SUBJECTS[subjectType] ?? words(subjectType)}
          value={subjectId}
          onChange={setSubjectId}
          options={subjectOpts}
          wide
        />
      ) : (
        <Banner>{`Reviews of ${words(subjectType).toLowerCase()} items are started from the screen where that item is edited.`}</Banner>
      )}
      <PersonPicker
        labelText="Reviewer"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
        roles={[
          "TRAINER",
          "QA_OFFICER",
          "DEPARTMENT_HEAD",
          "PROGRAMME_COORDINATOR",
          "EXAMINATION_OFFICER",
          "EXTERNAL_EXAMINER",
          "DEPUTY_PRINCIPAL",
          "PRINCIPAL",
        ]}
      />
      {subjectId && ok.length > 0 && (
        <p className="text-xs text-ink/60">
          {who && !okIds.includes(who)
            ? "That person is not on the list of eligible reviewers for this item."
            : `${ok.length} eligible reviewer${ok.length === 1 ? "" : "s"} for this item.`}
        </p>
      )}
      <DateTimeField
        label="Due by (optional)"
        value={due}
        onChange={setDue}
        hint="Defaults to the usual time for this kind of review; at most 90 days ahead."
      />
    </FormCard>
  );
}

/* ---------- keeping reviews moving ---------- */
function Overdue({ canSweep }: { canSweep: boolean }) {
  const od = useGet<unknown>(`${QA}/reviews/overdue`);
  const dl = useGet<unknown>(`${QA}/reviews/deadlines`);
  const dir = useDirectory();
  const [due, setDue] = useState("");
  const [who, setWho] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const act = useAction(() => {
    od.reload();
    dl.reload();
    setOpen("");
  });
  const sweep = useCall<unknown>();
  const rows = rowsIn(od.data, "reviews", "items");
  const d = rec(dl.data);
  const nameOf = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "A colleague";
  return (
    <div className="space-y-4">
      <Loaded q={dl}>
        {() => (
          <Tally
            items={Object.entries(d)
              .filter(([, v]) => typeof v === "number")
              .slice(0, 6)
              .map(([k, v]) => ({
                k: words(k.replace(/([A-Z])/g, " $1").toLowerCase()),
                v: String(v),
                tone: /overdue|late/i.test(k) && num(v) > 0 ? ("danger" as const) : undefined,
              }))}
          />
        )}
      </Loaded>
      <Panel
        title="Late reviews"
        action={
          canSweep ? (
            <Go
              quiet
              busy={sweep.busy}
              onClick={() => sweep.call(`${QA}/reviews/deadlines/sweep`, "POST")}
            >
              Send reminders now
            </Go>
          ) : undefined
        }
      >
        {sweep.data !== null && <Banner tone="ok">Reminders were sent for late reviews.</Banner>}
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        <Loaded q={od}>
          {() => (
            <ItemList
              rows={rows}
              empty="No review is late."
              tone={() => "warn"}
              title={(r) => KINDS[str(r.kind)]?.label ?? words(str(r.kind))}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "Reviewer", v: nameOf(str(r.reviewerId)) },
                { k: "Was due", v: stampOf(r.dueAt) },
                { k: "About", v: words(str(r.subjectType)) },
              ]}
              actions={(r) => (
                <>
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                  >
                    Change it
                  </button>
                  <TwoStep
                    danger
                    label="Withdraw"
                    sure="Yes, withdraw"
                    onYes={() =>
                      act.run(
                        `${QA}/reviews/${idOf(r)}/withdraw`,
                        "POST",
                        { reason: "Withdrawn by the requester." },
                        "Review withdrawn.",
                      )
                    }
                  />
                </>
              )}
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-2 border-t border-line pt-2">
                    <DateTimeField label="New due date" value={due} onChange={setDue} />
                    <Field label="Why" value={reason} onChange={setReason} max={300} />
                    <Go
                      busy={act.busy}
                      disabled={!due}
                      onClick={() =>
                        act.run(
                          `${QA}/reviews/${idOf(r)}/due`,
                          "PUT",
                          { dueAt: iso(due), reason: reason.trim() || null },
                          "Due date changed.",
                        )
                      }
                    >
                      Save the new date
                    </Go>
                    <PersonPicker
                      labelText="Or give it to someone else"
                      value={who}
                      onChange={setWho}
                      people={dir.people}
                      ok={dir.ok}
                    />
                    <Go
                      quiet
                      busy={act.busy}
                      disabled={!who}
                      onClick={() =>
                        act.run(
                          `${QA}/reviews/${idOf(r)}/reassign`,
                          "POST",
                          { reviewerId: who },
                          "Review reassigned.",
                        )
                      }
                    >
                      Reassign
                    </Go>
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
      </Panel>
    </div>
  );
}

export default function QaReviews({ manage }: { manage: boolean }) {
  const mine = useMemo(() => manage, [manage]);
  return (
    <div className="space-y-5">
      <Mine />
      <div className="grid gap-4 lg:grid-cols-2">
        <Ask />
        <Aside title="How reviews work">
          A review is a short checklist with a note. A review passes only when every point is met;
          any point that is not met needs a written reason, and the item goes back to its owner.
          Reviews cannot be done by the person who wrote the item.
        </Aside>
      </div>
      <Overdue canSweep={mine} />
    </div>
  );
}
