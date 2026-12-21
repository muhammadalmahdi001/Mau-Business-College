// A64 ENR — one enrolment up close: its history, controlled status changes, access dates, class and cohort, a move to another course, and the class lists.
// Real routes (under /enrolment-ops): GET /history/:enrollmentId, POST /status/:enrollmentId, GET|PUT|DELETE /window/:enrollmentId,
// PUT /allocation/:enrollmentId, POST /transfer/:enrollmentId, GET /allocation/summary, GET /allocation/members.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { dateTimeLocalToIso, isoToDateTimeLocal } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { Section } from "../ui62";
import { E } from "./enrRoutes";
import { EnrolmentPicker, rowsOf, type EnrolRow } from "./enrShared";

const MOVES: Record<string, string[]> = {
  in_progress: ["completed", "failed", "withdrawn"],
  completed: [],
  failed: ["in_progress"],
  withdrawn: ["in_progress"],
};
const STATUS_NAME: Record<string, string> = {
  in_progress: "In progress",
  completed: "Completed",
  failed: "Failed",
  withdrawn: "Withdrawn",
};

export function EnrolmentRecordPanel() {
  const [enrol, setEnrol] = useState<EnrolRow | null>(null);
  const [n, setN] = useState(0);
  return (
    <div className="space-y-4">
      <Banner>
        Find a learner, choose one of their enrolments, and manage it here. Every change is written
        to the enrolment’s history with your name.
      </Banner>
      <EnrolmentPicker
        value={enrol}
        onChange={(e) => {
          setEnrol(e);
          setN((x) => x + 1);
        }}
      />
      {enrol && (
        <div className="space-y-4" key={`${enrol.id}-${n}`}>
          <StatusSection
            e={enrol}
            onChanged={(s) =>
              setEnrol({
                ...enrol,
                status: s,
                label: enrol.label.replace(/ · [a-z ]+$/, ` · ${s.replace(/_/g, " ")}`),
              })
            }
          />
          <WindowSection id={enrol.id} />
          <ClassSection id={enrol.id} />
          <TransferSection e={enrol} />
        </div>
      )}
    </div>
  );
}

function StatusSection({ e, onChanged }: { e: EnrolRow; onChanged: (to: string) => void }) {
  const [k, setK] = useState(0);
  const hist = useGet<unknown>(E.getHistory(e.id), [e.id, k]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const act = useAction(() => setK((x) => x + 1));
  const options = MOVES[e.status] ?? [];
  const needReason = to === "withdrawn" || to === "failed";
  const problem = !to
    ? "Choose the new status."
    : needReason && reason.trim().length < 3
      ? "Say why. A reason is required for withdrawn and failed."
      : reason.length > 500
        ? "Keep the reason under 500 letters."
        : "";
  const rows = rowsOf(hist.data, "items", "history");
  return (
    <Panel title={`Status of ${e.unitCode}`} note={`Now: ${STATUS_NAME[e.status] ?? e.status}.`}>
      {options.length === 0 ? (
        <State tone="neutral">
          {e.status === "completed"
            ? "A completed enrolment cannot be changed."
            : "No change is possible from this status."}
        </State>
      ) : (
        <FormCard
          title="Change the status"
          submit="Change the status"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          danger={to === "withdrawn"}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              E.postStatus(e.id),
              "POST",
              { to, reason: reason.trim() || null },
              `Status is now ${STATUS_NAME[to] ?? to}.`,
            );
            if (ok) {
              onChanged(to);
              setTo("");
              setReason("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Change is off because: {problem}</p>}
          <Select
            label="New status"
            value={to}
            onChange={setTo}
            none="Choose…"
            options={options.map((o) => ({ id: o, label: STATUS_NAME[o] ?? o }))}
          />
          <Field
            label={needReason ? "Reason (required)" : "Reason (optional)"}
            value={reason}
            onChange={setReason}
            area
            rows={2}
            max={500}
          />
        </FormCard>
      )}
      <Loaded q={hist}>
        {() => (
          <AutoTable
            caption="Status history"
            rows={rows.map((r) => ({
              When: stamp(str(r.at ?? r.createdAt)),
              From: str(r.from ?? r.fromStatus).replace(/_/g, " "),
              To: str(r.to ?? r.toStatus).replace(/_/g, " "),
              By: str(r.byName ?? r.actorName ?? r.byId).slice(0, 30),
              Reason: str(r.reason),
            }))}
            empty="No changes recorded yet."
          />
        )}
      </Loaded>
    </Panel>
  );
}

function WindowSection({ id }: { id: string }) {
  const [k, setK] = useState(0);
  const q = useGet<unknown>(E.getWindow(id), [id, k]);
  const act = useAction(() => setK((x) => x + 1));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const w = rec(q.data);
  useEffect(() => {
    setFrom(isoToDateTimeLocal(str(w.startsAt) || null));
    setTo(isoToDateTimeLocal(str(w.endsAt) || null));
  }, [w.startsAt, w.endsAt]);
  const f = from ? new Date(from).getTime() : null;
  const t = to ? new Date(to).getTime() : null;
  const problem =
    !f && !t
      ? "Give a start date, an end date, or both."
      : f && t && t <= f
        ? "The end must be after the start."
        : t && t < Date.now() - 86_400_000
          ? "The end date is already in the past."
          : f && t && t - f > 3 * 366 * 86_400_000
            ? "A window cannot be longer than three years."
            : "";
  const has = !!(str(w.startsAt) || str(w.endsAt));
  return (
    <Panel
      title="Access dates"
      note="Outside these dates the learner cannot open the course, if date checks are switched on in the access policy."
    >
      <Loaded q={q}>
        {() => (
          <FormCard
            title={has ? "Change the dates" : "Set the dates"}
            submit="Save the dates"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={() =>
              act.run(
                E.putWindow(id),
                "PUT",
                {
                  startsAt: from ? dateTimeLocalToIso(from) : null,
                  endsAt: to ? dateTimeLocalToIso(to) : null,
                },
                "Dates saved.",
              )
            }
          >
            {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
            <label className="block text-sm font-medium">
              Opens
              <input
                type="datetime-local"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
              />
            </label>
            <label className="block text-sm font-medium">
              Closes
              <input
                type="datetime-local"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
              />
            </label>
            {has && (
              <TwoStep
                label="Remove the dates"
                sure="Yes, remove"
                onYes={() =>
                  void act.run(
                    E.deleteWindow(id),
                    "DELETE",
                    undefined,
                    "Dates removed. The course is open.",
                  )
                }
              />
            )}
          </FormCard>
        )}
      </Loaded>
    </Panel>
  );
}

function ClassSection({ id }: { id: string }) {
  const [cohort, setCohort] = useState("");
  const [group, setGroup] = useState("");
  const act = useAction();
  const problem =
    cohort.length > 20
      ? "A cohort code is at most 20 letters."
      : group.length > 30
        ? "A class name is at most 30 letters."
        : !cohort.trim() && !group.trim()
          ? "Type a cohort code, a class name, or both. Leave both empty only to clear them."
          : "";
  return (
    <FormCard
      title="Cohort and class"
      submit="Save"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem && (cohort !== "" || group !== "")}
      onSubmit={() =>
        act.run(
          E.putAllocation(id),
          "PUT",
          { cohortCode: cohort.trim() || null, classGroup: group.trim() || null },
          "Saved.",
        )
      }
    >
      {problem && (cohort !== "" || group !== "") && (
        <p className="text-xs text-ink/60">Save is off because: {problem}</p>
      )}
      <Field
        label="Cohort code"
        value={cohort}
        onChange={setCohort}
        max={20}
        placeholder="e.g. 2026-JAN"
      />
      <Field
        label="Class name (optional)"
        value={group}
        onChange={setGroup}
        max={30}
        placeholder="e.g. Group B"
      />
      <p className="text-xs text-ink/60">
        Saving with both boxes empty takes the learner out of any cohort.
      </p>
    </FormCard>
  );
}

function TransferSection({ e }: { e: EnrolRow }) {
  const opts = useGet<unknown>("/registry/enrolment-options");
  const act = useAction();
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const unit = rowsOf(opts.data).find((u) => str(u.code) === e.unitCode);
  const courses = asArr<Rec>(unit?.courses).map((c) => ({ id: str(c.id), label: str(c.title) }));
  const problem = !to
    ? "Choose the new course."
    : reason.trim().length < 5
      ? "Give a reason (at least 5 letters)."
      : reason.length > 500
        ? "Keep the reason under 500 letters."
        : "";
  return (
    <FormCard
      title={`Move to another course of ${e.unitCode}`}
      submit="Move the learner"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        if (
          !(await confirmAction(
            "Move this learner to the other course? Their progress stays with the enrolment.",
          ))
        )
          return;
        const ok = await act.run(
          E.postTransfer(e.id),
          "POST",
          { toCourseId: to, reason: reason.trim() },
          "Moved.",
        );
        if (ok) {
          setTo("");
          setReason("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Moving is off because: {problem}</p>}
      <Choose1
        label="New course"
        value={to}
        onChange={setTo}
        options={courses}
        none={
          opts.busy
            ? "Loading…"
            : courses.length
              ? "Choose a course…"
              : "No other course runs this unit"
        }
        wide
      />
      <Field label="Reason" value={reason} onChange={setReason} area rows={2} max={500} />
    </FormCard>
  );
}

export function ClassListsPanel() {
  const opts = useGet<unknown>("/registry/enrolment-options");
  const [unitId, setUnitId] = useState("");
  const summary = useGet<unknown>(`${E.getAllocationSummary}${unitId ? `?unitId=${unitId}` : ""}`, [
    unitId,
  ]);
  const [cohort, setCohort] = useState("");
  const [group, setGroup] = useState("");
  const members = useGet<unknown>(
    cohort
      ? `${E.getAllocationMembers}?cohortCode=${encodeURIComponent(cohort)}${group ? `&classGroup=${encodeURIComponent(group)}` : ""}`
      : null,
    [cohort, group],
  );
  const units = rowsOf(opts.data).map((u) => ({
    id: str(u.id),
    label: `${str(u.code)} · ${str(u.title)}`,
  }));
  const s = rec(summary.data);
  const cohorts = asArr<Rec>(s.cohorts ?? summary.data);
  const m = rowsOf(members.data, "items", "members");
  return (
    <div className="space-y-4">
      <Banner>See how many learners are in each cohort and class, and open a class list.</Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setCohort("");
          setGroup("");
        }}
        options={units}
        none="All units"
        wide
      />
      <Loaded q={summary}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Cohorts", v: cohorts.length },
                {
                  k: "Not in a cohort",
                  v: num(s.unallocated),
                  tone: num(s.unallocated) ? "warn" : "ok",
                },
              ]}
            />
            {cohorts.length === 0 ? (
              <Empty>No cohorts yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {cohorts.map((c, i) => (
                  <li key={i} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(c.cohortCode ?? c.cohort)}{" "}
                        <span className="text-xs text-ink/60">
                          · {num(c.count ?? c.total)} learners
                        </span>
                      </span>
                      <Go
                        quiet
                        onClick={() => {
                          setCohort(str(c.cohortCode ?? c.cohort));
                          setGroup("");
                        }}
                      >
                        Open the list
                      </Go>
                    </div>
                    {asArr<Rec>(c.classGroups ?? c.groups).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {asArr<Rec>(c.classGroups ?? c.groups).map((g, j) => (
                          <button
                            key={j}
                            type="button"
                            className="min-h-[44px] rounded border border-line px-3 text-xs"
                            onClick={() => {
                              setCohort(str(c.cohortCode ?? c.cohort));
                              setGroup(str(g.name ?? g.classGroup));
                            }}
                          >
                            {str(g.name ?? g.classGroup)} ({num(g.count)})
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Loaded>
      {cohort && (
        <Section title={`Class list: ${cohort}${group ? ` / ${group}` : ""}`}>
          <Loaded q={members}>
            {() => (
              <AutoTable
                caption="Learners"
                rows={m.map((r) => ({
                  Name: str(r.studentName),
                  Number: str(r.studentNumber),
                  Unit: str(r.unitCode),
                  Status: str(r.status).replace(/_/g, " "),
                }))}
                empty="No learners in this class."
              />
            )}
          </Loaded>
          <StatusPill status={m.length ? "active" : "empty"} />
        </Section>
      )}
    </div>
  );
}
