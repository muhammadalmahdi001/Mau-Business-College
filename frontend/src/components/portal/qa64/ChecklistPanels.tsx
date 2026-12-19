// A64 QA — doing a review: the pack for each kind of review, its checklist, accessibility findings that are fixed and re-checked, and the policy review cycle.
// Real routes (under /registry-qa): GET /assignments/:id/guide-moderation, GET /assignments/:id/guide-moderation/status, POST /reviews/:id/moderation,
// GET /assignments/:id/rubric-review, GET /assignments/:id/rubric-review/status, POST /reviews/:id/rubric, GET /resources/:id/quality, POST /reviews/:id/resource,
// POST /reviews/:id/accessibility, POST /reviews/:id/accessibility/findings/:index, POST /reviews/:id/accessibility/reverify, GET /accessibility/backlog,
// POST /reviews/:id/policy, GET /policies/cycle, GET /policies/:id/history.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { RowGrid, Select, State } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { ResultView, Stat, Stats } from "../ui62";
import {
  ChecklistForm,
  KIND_SPECS,
  SUBJECT_LABEL,
  kindLabel,
  rowsOf,
  type KindId,
} from "./qaShared";
import { Q } from "./qaRoutes";

function PackAndStatus({ pack, status, title }: { pack: string; status: string; title: string }) {
  const p = useGet<unknown>(pack);
  const s = useGet<unknown>(status);
  const st = rec(s.data);
  const stale = bool(st.stale) || bool(st.outOfDate);
  return (
    <Panel title={title}>
      <Loaded q={s}>
        {() => (
          <div className="space-y-2">
            {stale && (
              <State tone="warn">
                This item changed after it was last reviewed, so the earlier review is out of date.
              </State>
            )}
            <FactList data={s.data} />
          </div>
        )}
      </Loaded>
      <Loaded q={p}>{() => <ResultView data={p.data} caption="What you are reviewing" />}</Loaded>
    </Panel>
  );
}

export function ReviewWorkspace({ review, onDone }: { review: Rec; onDone: () => void }) {
  const id = str(review.id);
  const kind = str(review.kind) as KindId;
  const subjectId = str(review.subjectId);
  const subjectType = str(review.subjectType);
  const act = useAction(onDone);
  const spec = KIND_SPECS[kind];
  if (!spec) return <State tone="warn">This kind of review has no form here.</State>;

  const submit = (path: string) => (checklist: Record<string, boolean>, note: string | null) =>
    act.run(path, "POST", { checklist, note }, "Review submitted. Thank you.");

  return (
    <div className="space-y-4">
      <Banner>
        <strong>{kindLabel(kind)}</strong> · {SUBJECT_LABEL[subjectType] ?? subjectType}
        {str(review.dueAt) && <> · due {stamp(str(review.dueAt))}</>}
      </Banner>
      {kind === "moderation" && (
        <>
          <PackAndStatus
            pack={Q.getAssignmentsGuideModeration(subjectId)}
            status={Q.getAssignmentsGuideModerationStatus(subjectId)}
            title="The marking guide"
          />
          <ChecklistForm
            kind={kind}
            title="Moderation checklist"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            onSubmit={submit(Q.postReviewsModeration(id))}
          />
        </>
      )}
      {kind === "rubric" && (
        <>
          <PackAndStatus
            pack={Q.getAssignmentsRubricReview(subjectId)}
            status={Q.getAssignmentsRubricReviewStatus(subjectId)}
            title="The rubric"
          />
          <ChecklistForm
            kind={kind}
            title="Rubric checklist"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            onSubmit={submit(Q.postReviewsRubric(id))}
          />
        </>
      )}
      {kind === "resource_quality" && (
        <ResourceReview
          id={id}
          subjectId={subjectId}
          subjectType={subjectType}
          act={act}
          submit={submit}
        />
      )}
      {kind === "accessibility" && <AccessibilityReview id={id} act={act} />}
      {kind === "integrity_policy" && (
        <PolicyReview id={id} subjectId={subjectId} act={act} submit={submit} />
      )}
      {(kind === "course_review" || kind === "external_examiner") && (
        <State tone="neutral">
          Course reviews and external examiner reports are written in the report editor on the
          course page. Their checklist is:{" "}
          {spec.checklist.map((c) => c.replace(/_/g, " ")).join("; ")}.
        </State>
      )}
    </div>
  );
}

type Act = ReturnType<typeof useAction>;

function ResourceReview({
  id,
  subjectId,
  subjectType,
  act,
  submit,
}: {
  id: string;
  subjectId: string;
  subjectType: string;
  act: Act;
  submit: (p: string) => (c: Record<string, boolean>, n: string | null) => unknown;
}) {
  const pack = useGet<unknown>(`${Q.getResourcesQuality(subjectId)}?subjectType=${subjectType}`, [
    subjectId,
    subjectType,
  ]);
  return (
    <>
      <Panel title="The resource">
        <Loaded q={pack}>{() => <ResultView data={pack.data} caption="Resource details" />}</Loaded>
      </Panel>
      <ChecklistForm
        kind="resource_quality"
        title="Resource quality checklist"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={submit(Q.postReviewsResource(id))}
      />
    </>
  );
}

type Sev = "minor" | "major" | "blocker";

function AccessibilityReview({ id, act }: { id: string; act: Act }) {
  const [findings, setFindings] = useState<Record<string, string>[]>([]);
  const list = findings.filter((f) => (f.item ?? "").trim());
  const bad = list.find((f) => (f.item ?? "").length > 120 || (f.detail ?? "").length > 500);
  const problem =
    list.length > 50
      ? "At most 50 findings."
      : bad
        ? "Keep each finding to 120 letters and its detail to 500."
        : "";
  return (
    <ChecklistForm
      kind="accessibility"
      title="Accessibility checklist"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      extraProblem={problem}
      onSubmit={(checklist, note) =>
        act.run(
          Q.postReviewsAccessibility(id),
          "POST",
          {
            checklist,
            findings: list.map((f) => ({
              item: f.item.trim(),
              severity: (f.severity || "minor") as Sev,
              status: "open",
              ...(f.detail?.trim() ? { detail: f.detail.trim() } : {}),
            })),
            note,
          },
          "Review submitted. Findings are now tracked until fixed.",
        )
      }
    >
      <RowGrid
        label="Problems you found"
        columns={[
          { key: "item", head: "What is wrong", width: "w-1/3" },
          { key: "severity", head: "How serious (minor, major, blocker)", placeholder: "minor" },
          { key: "detail", head: "Where / how to fix" },
        ]}
        rows={findings}
        onChange={setFindings}
        blank={{ item: "", severity: "minor", detail: "" }}
        max={50}
        addLabel="Add a finding"
      />
    </ChecklistForm>
  );
}

function PolicyReview({
  id,
  subjectId,
  act,
  submit,
}: {
  id: string;
  subjectId: string;
  act: Act;
  submit: (p: string) => (c: Record<string, boolean>, n: string | null) => unknown;
}) {
  const history = useGet<unknown>(Q.getPoliciesHistory(subjectId), [subjectId]);
  const rows = rowsOf(history.data, "items", "reviews");
  return (
    <>
      <Panel title="Earlier reviews of this policy">
        <Loaded q={history}>
          {() => (
            <AutoTable
              caption="History"
              rows={rows.map((r) => ({
                When: stamp(str(r.completedAt ?? r.createdAt)),
                Reviewer: str(r.reviewerName ?? r.reviewerId).slice(0, 30),
                Outcome: str(r.outcome ?? r.status),
              }))}
              empty="This policy has not been reviewed before."
            />
          )}
        </Loaded>
      </Panel>
      <ChecklistForm
        kind="integrity_policy"
        title="Policy checklist"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={submit(Q.postReviewsPolicy(id))}
      />
    </>
  );
}

export function FindingsPanel() {
  const [n, setN] = useState(0);
  const backlog = useGet<unknown>(Q.getAccessibilityBacklog, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [status, setStatus] = useState<"fixed" | "accepted">("fixed");
  const [note, setNote] = useState("");
  const rows = rowsOf(backlog.data, "items", "findings", "backlog");
  const blockers = rows.filter((r) => str(r.severity) === "blocker").length;
  return (
    <div className="space-y-4">
      <Banner>
        Accessibility problems that reviewers found and nobody has dealt with yet. When something is
        fixed, say so; then ask for a re-check. If a problem cannot be fixed, it can be accepted
        with a reason.
      </Banner>
      <Loaded q={backlog}>
        {() => (
          <div className="space-y-3">
            <Stats>
              <Stat label="Open problems" value={rows.length} tone={rows.length ? "warn" : "ok"} />
              <Stat label="Blockers" value={blockers} tone={blockers ? "danger" : "ok"} />
            </Stats>
            {rows.length === 0 ? (
              <Empty>No accessibility problems are waiting.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r, i) => {
                  const key = `${str(r.reviewId)}-${num(r.index, i)}`;
                  return (
                    <li key={key} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(r.item)}</span>
                        <StatusPill status={str(r.severity)} />
                      </div>
                      <p className="text-xs text-ink/60">
                        {SUBJECT_LABEL[str(r.subjectType)] ?? str(r.subjectType)}{" "}
                        {str(r.subjectTitle)}
                      </p>
                      {str(r.detail) && <p className="mt-1">{str(r.detail)}</p>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          quiet
                          onClick={() => {
                            setOpen(open === key ? "" : key);
                            setNote("");
                            setStatus("fixed");
                          }}
                        >
                          Deal with it
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              Q.postReviewsAccessibilityReverify(str(r.reviewId)),
                              "POST",
                              undefined,
                              "The reviewer is asked to check again.",
                            )
                          }
                        >
                          Ask for a re-check
                        </Go>
                      </div>
                      {open === key && (
                        <div className="mt-3 space-y-2 border-t border-line pt-3">
                          <Select
                            label="What happened?"
                            value={status}
                            onChange={(v) => setStatus(v as "fixed" | "accepted")}
                            options={[
                              { id: "fixed", label: "It is fixed" },
                              { id: "accepted", label: "We accept it as it is" },
                            ]}
                          />
                          <Field
                            label="Say what was done, or why it is accepted"
                            value={note}
                            onChange={setNote}
                            max={500}
                          />
                          <Go
                            busy={act.busy}
                            disabled={note.trim().length < 3}
                            onClick={async () => {
                              if (
                                await act.run(
                                  Q.postReviewsAccessibilityFindings(
                                    str(r.reviewId),
                                    String(num(r.index, i)),
                                  ),
                                  "POST",
                                  { status, note: note.trim() },
                                  "Recorded.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Save
                          </Go>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function PolicyCyclePanel() {
  const q = useGet<unknown>(Q.getPoliciesCycle);
  const rows = rowsOf(q.data, "items", "policies");
  const due = rows.filter((r) => bool(r.due) || bool(r.overdue)).length;
  const [open, setOpen] = useState("");
  const hist = useGet<unknown>(open ? Q.getPoliciesHistory(open) : null, [open]);
  const hrows = rowsOf(hist.data, "items", "reviews");
  return (
    <div className="space-y-4">
      <Banner>
        Every policy must be reviewed at least once a year. This shows which are due, when each was
        last reviewed, and its review history.
      </Banner>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Policies", v: rows.length },
                { k: "Due for review", v: due, tone: due ? "warn" : "ok" },
              ]}
            />
            {rows.length === 0 ? (
              <Empty>No policies are listed.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((p) => (
                  <li key={str(p.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{str(p.title ?? p.name)}</span>
                      <StatusPill
                        status={bool(p.overdue) ? "overdue" : bool(p.due) ? "due" : "current"}
                      />
                    </div>
                    <p className="text-xs text-ink/60">
                      {str(p.lastReviewedAt)
                        ? `Last reviewed ${stamp(str(p.lastReviewedAt))}`
                        : "Never reviewed"}
                      {str(p.nextDueAt) && ` · next due ${stamp(str(p.nextDueAt))}`}
                    </p>
                    <Go quiet onClick={() => setOpen(open === str(p.id) ? "" : str(p.id))}>
                      {open === str(p.id) ? "Hide history" : "Show history"}
                    </Go>
                    {open === str(p.id) && (
                      <Loaded q={hist}>
                        {() => (
                          <AutoTable
                            caption="Review history"
                            rows={hrows.map((r) => ({
                              When: stamp(str(r.completedAt ?? r.createdAt)),
                              Reviewer: str(r.reviewerName ?? r.reviewerId).slice(0, 30),
                              Outcome: str(r.outcome ?? r.status),
                            }))}
                            empty="No reviews yet."
                          />
                        )}
                      </Loaded>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
