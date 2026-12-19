// A62 CNT — lesson lifecycle: archive and restore, release timing, who can see a lesson, expiry, ownership, prerequisites and time estimates.
// Real routes (under /registry-cnt43): POST /lessons/:id/archive, POST /lessons/:id/restore, GET /courses/:id/archived-lessons, GET /lessons/:id/archive-status,
// PUT|GET /lessons/:id/release, PUT|GET /lessons/:id/visibility, GET /courses/:id/restricted-lessons, PUT|GET /lessons/:id/expiry, POST /expiry/sweep,
// POST /lessons/:id/ownership/transfer, POST /lessons/:id/ownership/claim, GET /lessons/:id/ownership, GET /courses/:id/orphaned-lessons,
// PUT|GET /lessons/:id/prerequisites, GET /lessons/:id/prerequisite-map, GET|PUT /lessons/:id/time, GET /courses/:id/time-total.
import { useEffect, useState } from "react";
import { Loaded, day, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, DateTimeField, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { AutoTable, Choose1, FactList, iso, local } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, whole, type LessonPick } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";

const B = "/registry-cnt43";

/* ---------- archive and restore ---------- */

export function ArchivePanel({ p }: { p: LessonPick }) {
  const [n, setN] = useState(0);
  const status = useGet<unknown>(`${B}/lessons/${p.lessonId}/archive-status`, [p.lessonId, n]);
  const archived = useGet<unknown>(`${B}/courses/${p.courseId}/archived-lessons`, [p.courseId, n]);
  const [reason, setReason] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const st = rec(status.data);
  const isArchived = st.archived === true || !!str(st.archivedAt);
  const rows = asArr<Rec>(archived.data);
  return (
    <div className="space-y-4">
      <Section
        title={`“${p.lessonTitle}”`}
        note="Archiving hides a lesson from learners without deleting it. Progress and history are kept, and it can be restored."
      >
        <Loaded q={status}>
          {() => (
            <div className="space-y-3">
              <Banner
                tone={isArchived ? "warn" : "ok"}
                title={isArchived ? "This lesson is archived" : "This lesson is live"}
              >
                {isArchived
                  ? `Archived ${when(str(st.archivedAt))}${str(st.reason) ? ` because: ${str(st.reason)}` : ""}.`
                  : "Learners can see it as normal."}
              </Banner>
              {isArchived ? (
                <div className="flex flex-wrap items-center gap-3">
                  <Go
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${B}/lessons/${p.lessonId}/restore`,
                        "POST",
                        undefined,
                        "Lesson restored.",
                      )
                    }
                  >
                    Restore this lesson
                  </Go>
                  {act.msg && (
                    <span role="status" className="text-sm text-forest">
                      {act.msg}
                    </span>
                  )}
                  {act.err && (
                    <span role="alert" className="text-sm text-red-700">
                      {act.err}
                    </span>
                  )}
                </div>
              ) : (
                <FormCard
                  title="Archive this lesson"
                  submit="Archive"
                  danger
                  busy={act.busy}
                  msg={act.msg}
                  err={act.err}
                  disabled={reason.trim().length < 3}
                  onSubmit={async () => {
                    if (
                      await act.run(
                        `${B}/lessons/${p.lessonId}/archive`,
                        "POST",
                        { reason: reason.trim() },
                        "Lesson archived.",
                      )
                    )
                      setReason("");
                  }}
                >
                  <Field
                    label="Why is it being archived?"
                    value={reason}
                    onChange={setReason}
                    max={300}
                    hint="At least 3 characters. This is shown to other trainers."
                  />
                </FormCard>
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="Archived lessons in this course">
        <Loaded q={archived}>
          {() =>
            rows.length ? (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line p-2 text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(r.title)}</span>
                      <span className="block text-xs text-ink/60">
                        {str(r.reason)} {r.archivedAt ? `· ${day(str(r.archivedAt))}` : ""}
                      </span>
                    </span>
                    <TwoStep
                      label="Restore"
                      sure="Yes, restore"
                      onYes={() =>
                        void act.run(
                          `${B}/lessons/${str(r.id)}/restore`,
                          "POST",
                          undefined,
                          "Lesson restored.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">Nothing in this course is archived.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- release timing, visibility, expiry ---------- */

function ReleaseForm({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/release`, [p.lessonId]);
  const [mode, setMode] = useState<"now" | "date" | "after">("now");
  const [at, setAt] = useState("");
  const [after, setAfter] = useState("");
  const [days, setDays] = useState("0");
  const act = useAction(q.reload);
  useEffect(() => {
    const r = rec(q.data);
    if (r.releaseAt) {
      setMode("date");
      setAt(local(str(r.releaseAt)));
    } else if (r.releaseAfterLessonId) {
      setMode("after");
      setAfter(str(r.releaseAfterLessonId));
      setDays(String(num(r.releaseAfterDays)));
    } else setMode("now");
  }, [q.data]);
  const others = p.outline.lessons
    .filter((l) => l.id !== p.lessonId)
    .map((l) => ({ id: l.id, label: `${l.moduleTitle ? `${l.moduleTitle} · ` : ""}${l.title}` }));
  const d = whole(days);
  const problem =
    mode === "date" && !at
      ? "Pick the date and time."
      : mode === "after" && !after
        ? "Choose the lesson that must be finished first."
        : mode === "after" && (d === null || d < 0 || d > 365)
          ? "Days after must be 0 to 365."
          : "";
  const state = rec(q.data);
  return (
    <FormCard
      title="When learners can open it"
      note="Leave it open now, set a date, or open it some days after a learner finishes another lesson."
      submit="Save release"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={() =>
        act.run(
          `${B}/lessons/${p.lessonId}/release`,
          "PUT",
          mode === "now"
            ? { releaseAt: null, releaseAfterLessonId: null, releaseAfterDays: null }
            : mode === "date"
              ? { releaseAt: iso(at), releaseAfterLessonId: null, releaseAfterDays: null }
              : { releaseAt: null, releaseAfterLessonId: after, releaseAfterDays: d },
          "Release saved.",
        )
      }
    >
      {(state.open === false || state.released === false) && (
        <Banner tone="warn" title="Not open to learners yet">
          {str(state.reason, "A release rule is holding this lesson back.")}
        </Banner>
      )}
      <Segmented
        name="Release rule"
        value={mode}
        onChange={setMode}
        options={[
          { id: "now", label: "Open now" },
          { id: "date", label: "On a date" },
          { id: "after", label: "After another lesson" },
        ]}
      />
      {mode === "date" && <DateTimeField label="Open on" value={at} onChange={setAt} />}
      {mode === "after" && (
        <div className="flex flex-wrap gap-3">
          <Select
            label="Finish this lesson first"
            value={after}
            onChange={setAfter}
            options={others}
            none="Choose a lesson"
          />
          <NumBox
            label="Then wait"
            value={days}
            onChange={setDays}
            min={0}
            max={365}
            suffix="days"
          />
        </div>
      )}
    </FormCard>
  );
}

function VisibilityForm({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/visibility`, [p.lessonId]);
  const restricted = useGet<unknown>(`${B}/courses/${p.courseId}/restricted-lessons`, [p.courseId]);
  const [vis, setVis] = useState<"all" | "groups" | "staff">("all");
  const [groups, setGroups] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const act = useAction(() => {
    q.reload();
    restricted.reload();
  });
  useEffect(() => {
    const r = rec(q.data);
    const v = str(r.visibility);
    if (v === "groups" || v === "staff" || v === "all") setVis(v);
    if (Array.isArray(r.groups)) setGroups(asArr<string>(r.groups).map((x) => str(x)));
  }, [q.data]);
  const add = () => {
    const g = draft.trim().slice(0, 60);
    if (g && !groups.includes(g) && groups.length < 20) setGroups([...groups, g]);
    setDraft("");
  };
  const rows = asArr<Rec>(restricted.data);
  return (
    <div className="space-y-3">
      <FormCard
        title="Who can see it"
        note="Everyone enrolled, only certain groups, or staff only (a draft that is still being written)."
        submit="Save visibility"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={vis === "groups" && !groups.length}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/visibility`,
            "PUT",
            { visibility: vis, ...(vis === "groups" ? { groups } : {}) },
            "Visibility saved.",
          )
        }
      >
        <Segmented
          name="Visibility"
          value={vis}
          onChange={setVis}
          options={[
            { id: "all", label: "Everyone enrolled" },
            { id: "groups", label: "Certain groups" },
            { id: "staff", label: "Staff only" },
          ]}
        />
        {vis === "groups" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Group name" value={draft} onChange={setDraft} max={60} />
              <Go quiet onClick={add} disabled={!draft.trim()}>
                Add group
              </Go>
            </div>
            <ul className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <li key={g} className="border border-line px-2 py-1 text-sm">
                  {g}{" "}
                  <button
                    type="button"
                    className="ml-1 text-red-700"
                    aria-label={`Remove ${g}`}
                    onClick={() => setGroups(groups.filter((x) => x !== g))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            {!groups.length && <p className="text-xs text-red-700">Add at least one group.</p>}
          </div>
        )}
      </FormCard>
      <Section title="Restricted lessons in this course">
        <Loaded q={restricted}>
          {() =>
            rows.length ? (
              <AutoTable
                rows={rows}
                caption="Restricted lessons"
                only={["title", "visibility", "groups"]}
                max={4}
              />
            ) : (
              <p className="text-sm text-ink/60">
                Every lesson in this course is open to everyone enrolled.
              </p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

function ExpiryForm({ p, canSweep }: { p: LessonPick; canSweep: boolean }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/expiry`, [p.lessonId]);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState("");
  const [action, setAction] = useState<"hide" | "readonly">("hide");
  const act = useAction(q.reload);
  const sweep = useAction();
  useEffect(() => {
    const r = rec(q.data);
    setOn(!!r.expiresAt);
    setAt(r.expiresAt ? local(str(r.expiresAt)) : "");
    if (r.action === "readonly" || r.action === "hide") setAction(r.action);
  }, [q.data]);
  return (
    <div className="space-y-3">
      <FormCard
        title="When it expires"
        note="After the expiry time the lesson is either hidden or kept readable without new progress."
        submit="Save expiry"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={on && !at}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/expiry`,
            "PUT",
            { expiresAt: on ? iso(at) : null, action },
            "Expiry saved.",
          )
        }
      >
        <Check label="This lesson expires" checked={on} onChange={setOn} />
        {on && (
          <>
            <DateTimeField label="Expires on" value={at} onChange={setAt} />
            <Segmented
              name="After expiry"
              value={action}
              onChange={setAction}
              options={[
                { id: "hide", label: "Hide it" },
                { id: "readonly", label: "Keep it read-only" },
              ]}
            />
          </>
        )}
      </FormCard>
      {canSweep && (
        <Section
          title="Apply expiries now"
          note="Expiries are applied automatically; use this to apply them straight away. Administrators only."
        >
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Run the expiry sweep"
              sure="Yes, sweep now"
              onYes={() =>
                void sweep.run(`${B}/expiry/sweep`, "POST", undefined, "Sweep finished.")
              }
            />
            {sweep.msg && (
              <span role="status" className="text-sm text-forest">
                {sweep.msg}
              </span>
            )}
            {sweep.err && (
              <span role="alert" className="text-sm text-red-700">
                {sweep.err}
              </span>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

export function AccessPanel({ p, admin }: { p: LessonPick; admin: boolean }) {
  const [tab, setTab] = useState<"release" | "visibility" | "expiry">("release");
  return (
    <div className="space-y-3">
      <Segmented
        name="Access setting"
        value={tab}
        onChange={setTab}
        options={[
          { id: "release", label: "Release" },
          { id: "visibility", label: "Visibility" },
          { id: "expiry", label: "Expiry" },
        ]}
      />
      {tab === "release" && <ReleaseForm p={p} />}
      {tab === "visibility" && <VisibilityForm p={p} />}
      {tab === "expiry" && <ExpiryForm p={p} canSweep={admin} />}
    </div>
  );
}

/* ---------- ownership ---------- */

export function OwnershipPanel({ p }: { p: LessonPick }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/ownership`, [p.lessonId, n]);
  const orphans = useGet<unknown>(`${B}/courses/${p.courseId}/orphaned-lessons`, [p.courseId, n]);
  const dir = useDirectory();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const o = rec(q.data);
  const orphaned =
    o.orphaned === true || (!str(o.ownerId) && !str(rec(o.owner).id) && q.data !== null);
  const rows = asArr<Rec>(orphans.data);
  return (
    <div className="space-y-4">
      <Section
        title="Who owns this lesson"
        note="The owner is the trainer responsible for keeping it correct. When a trainer leaves, their lessons become unowned and must be claimed."
      >
        <Loaded q={q}>
          {() => (
            <>
              <FactList data={o} skip={["ownerId"]} />
              {orphaned && (
                <Banner tone="warn" title="Nobody owns this lesson">
                  Any trainer on the course can claim it.
                </Banner>
              )}
            </>
          )}
        </Loaded>
        {orphaned && (
          <div className="flex flex-wrap items-center gap-3">
            <Go
              busy={act.busy}
              onClick={() =>
                void act.run(
                  `${B}/lessons/${p.lessonId}/ownership/claim`,
                  "POST",
                  undefined,
                  "You now own this lesson.",
                )
              }
            >
              Claim this lesson
            </Go>
            {act.msg && (
              <span role="status" className="text-sm text-forest">
                {act.msg}
              </span>
            )}
          </div>
        )}
      </Section>
      <FormCard
        title="Hand it to someone else"
        submit="Transfer ownership"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!to}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/lessons/${p.lessonId}/ownership/transfer`,
              "POST",
              { toUserId: to, ...(note.trim() ? { note: note.trim() } : {}) },
              "Ownership transferred.",
            )
          ) {
            setTo("");
            setNote("");
          }
        }}
      >
        <PersonPicker
          labelText="New owner"
          value={to}
          onChange={setTo}
          people={dir.people}
          ok={dir.ok}
          roles={["TRAINER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"]}
        />
        <Field label="A note for them (optional)" value={note} onChange={setNote} max={300} />
      </FormCard>
      <Section title="Lessons in this course with no owner">
        <Loaded q={orphans}>
          {() =>
            rows.length ? (
              <ul className="list-disc pl-5 text-sm">
                {rows.map((r) => (
                  <li key={str(r.id ?? r.lessonId)}>{str(r.title)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-forest">Every lesson has an owner.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- prerequisites and time ---------- */

export function PrerequisitesPanel({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/prerequisites`, [p.lessonId]);
  const map = useGet<unknown>(`${B}/lessons/${p.lessonId}/prerequisite-map`, [p.lessonId]);
  const [ids, setIds] = useState<string[]>([]);
  const act = useAction(() => {
    q.reload();
    map.reload();
  });
  useEffect(() => {
    const r = q.data;
    const list = Array.isArray(r) ? r : asArr<Rec>(rec(r).prerequisites ?? rec(r).lessons);
    setIds(
      asArr<Rec>(list).map((x) => str(typeof x === "string" ? x : (rec(x).lessonId ?? rec(x).id))),
    );
  }, [q.data]);
  const options = p.outline.lessons
    .filter((l) => l.id !== p.lessonId)
    .map((l) => ({
      id: l.id,
      label: `${l.moduleTitle ? `${l.moduleTitle} · ` : ""}${l.title}`,
      hint: undefined as string | undefined,
    }));
  const mapRows = asArr<Rec>(rec(map.data).lessons ?? rec(map.data).map ?? map.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Lessons to finish first"
        note="Learners must complete these before this lesson opens. Up to 20; loops are refused."
        submit="Save prerequisites"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={ids.length > 20}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/prerequisites`,
            "PUT",
            { lessonIds: ids },
            "Prerequisites saved.",
          )
        }
      >
        <TickGroup legend="Prerequisite lessons" options={options} value={ids} onChange={setIds} />
        <p className="text-xs text-ink/60">
          {ids.length ? `${ids.length} chosen.` : "None chosen: the lesson is open once released."}
        </p>
      </FormCard>
      <Section
        title="Prerequisite map for the course"
        note="Every lesson that has prerequisites, and what it waits for."
      >
        <Loaded q={map}>
          {() =>
            mapRows.length ? (
              <ResultView data={mapRows} caption="Prerequisite map" />
            ) : (
              <p className="text-sm text-ink/60">No lesson in this course has prerequisites.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function TimePanel({ p }: { p: LessonPick }) {
  const q = useGet<unknown>(`${B}/lessons/${p.lessonId}/time`, [p.lessonId]);
  const total = useGet<unknown>(`${B}/courses/${p.courseId}/time-total`, [p.courseId]);
  const [mins, setMins] = useState("");
  const act = useAction(() => {
    q.reload();
    total.reload();
  });
  useEffect(() => {
    const r = rec(q.data);
    setMins(r.minutes ? String(num(r.minutes)) : "");
  }, [q.data]);
  const m = whole(mins);
  const problem =
    mins.trim() !== "" && (m === null || m < 1 || m > 600)
      ? "Minutes must be between 1 and 600."
      : "";
  const t = rec(total.data);
  const r = rec(q.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="How long this lesson takes"
        note="Learners see this as a time estimate. Leave it empty to remove the estimate."
        submit="Save estimate"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            `${B}/lessons/${p.lessonId}/time`,
            "PUT",
            { minutes: mins.trim() === "" ? null : m },
            "Estimate saved.",
          )
        }
      >
        <NumBox
          label="Minutes"
          value={mins}
          onChange={setMins}
          min={1}
          max={600}
          suffix="minutes"
          hint={
            r.estimated
              ? `The system's own estimate is about ${num(r.estimated)} minutes.`
              : undefined
          }
        />
        {problem && <p className="text-xs text-red-700">{problem}</p>}
      </FormCard>
      <Section title="Time for the whole course">
        <Loaded q={total}>
          {() => (
            <Stats>
              <Stat
                label="Total"
                value={
                  num(t.totalMinutes ?? t.minutes)
                    ? `${Math.floor(num(t.totalMinutes ?? t.minutes) / 60)} h ${num(t.totalMinutes ?? t.minutes) % 60} min`
                    : "—"
                }
              />
              <Stat label="Lessons with an estimate" value={num(t.estimated ?? t.withEstimate)} />
              <Stat
                label="Lessons without"
                value={num(t.missing ?? t.withoutEstimate)}
                tone={num(t.missing ?? t.withoutEstimate) ? "warn" : "ok"}
              />
            </Stats>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export { Choose1 };
