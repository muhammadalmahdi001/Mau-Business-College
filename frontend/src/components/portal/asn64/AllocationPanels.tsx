// A64 ASN — sharing marking between staff and marking twice: allocate scripts, hand work to someone else, record first/second/third marks, see disagreements.
// Real routes (under /registry-assignments): POST /assignments/:id/allocate, GET /allocations/mine, POST /submissions/:id/reallocate,
// POST|GET /submissions/:id/double-mark, GET /assignments/:id/disagreements.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Chip, Field } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory, nameOf, type Person } from "../ui58";
import { Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import {
  HandInPick,
  NeedAssignment,
  useBump,
  useHandIns,
  type StaffAssignment,
  type StaffPick,
} from "./asnShared";
import { A } from "./asnRoutes";

const MARKER_ROLES = [
  "TRAINER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "REGISTRAR",
  "PRINCIPAL",
  "SUPER_ADMIN",
];

function usePeopleMap() {
  const dir = useDirectory();
  const markers = useMemo(
    () => dir.people.filter((p) => p.active && MARKER_ROLES.includes(p.role)),
    [dir.people],
  );
  return { ...dir, markers };
}

function MarkerChips({
  people,
  chosen,
  onChange,
}: {
  people: Person[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  const [find, setFind] = useState("");
  const shown = people
    .filter(
      (p) => !chosen.includes(p.id) && p.label.toLowerCase().includes(find.trim().toLowerCase()),
    )
    .slice(0, 8);
  return (
    <div className="space-y-2">
      <Field
        label="Find a marker by name"
        value={find}
        onChange={setFind}
        placeholder="Start typing a name"
      />
      <div className="flex flex-wrap gap-2" aria-label="People you can add">
        {shown.map((p) => (
          <Chip key={p.id} on={false} onClick={() => onChange([...chosen, p.id])}>
            + {p.label}
          </Chip>
        ))}
        {shown.length === 0 && <span className="text-xs text-ink/60">No one else matches.</span>}
      </div>
      <div>
        <p className="text-sm font-medium">Markers sharing this work ({chosen.length})</p>
        {chosen.length === 0 ? (
          <p className="text-xs text-ink/60">No one chosen yet.</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-2">
            {chosen.map((id) => (
              <Chip key={id} on onClick={() => onChange(chosen.filter((c) => c !== id))}>
                {nameOf(people, id)} ✕
              </Chip>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AllocatePanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Share out the scripts that are handed in but not yet marked. Each script goes to one first
        marker; a percentage also go to a different second marker, so you can check the marking is
        consistent.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <AllocateForm key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function AllocateForm({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const people = usePeopleMap();
  const handIns = useHandIns(a.id, n);
  const [markers, setMarkers] = useState<string[]>([]);
  const [percent, setPercent] = useState("20");
  const act = useResult<Rec>();
  const result = act.data;
  const unmarked = handIns.rows.filter((r) => !/marked/i.test(r.label)).length;
  const pc = whole(percent);
  const problem =
    markers.length === 0
      ? "Choose at least one marker."
      : pc === null || pc < 0 || pc > 100
        ? "The second-marking share is a whole number from 0 to 100."
        : pc > 0 && markers.length < 2
          ? "Second marking needs at least two markers, so the first and second marker differ."
          : unmarked === 0 && !handIns.busy
            ? "There is no unmarked work to share out."
            : "";
  return (
    <div className="space-y-4">
      <Stats>
        <Stat label="Hand-ins" value={handIns.rows.length} />
        <Stat label="Waiting to be marked" value={unmarked} tone={unmarked ? "warn" : "ok"} />
        <Stat label="Markers chosen" value={markers.length} />
      </Stats>
      <FormCard
        title={`Share out “${a.title}”`}
        submit="Share out the work"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (pc === null) return;
          const res = await act.run(A.postAssignmentsAllocate(a.id), "POST", {
            markers,
            secondMarkPercent: pc,
          });
          if (res) bump();
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sharing is off because: {problem}</p>}
        {people.ok === false && (
          <State tone="warn">
            The staff list could not be loaded, so markers cannot be chosen.
          </State>
        )}
        <MarkerChips people={people.markers} chosen={markers} onChange={setMarkers} />
        <NumBox
          label="Share that also gets a second marker"
          value={percent}
          onChange={setPercent}
          min={0}
          max={100}
          suffix="%"
          hint="Scripts are picked for second marking at random. 0 means one marker per script."
        />
      </FormCard>
      {result && (
        <Section title="Who got what">
          <p className="text-sm">{num(result.allocated)} marking jobs were created.</p>
          <AutoTable
            caption="Jobs per marker"
            rows={asArr<Rec>(result.perMarker).map((r) => ({
              Marker: nameOf(people.people, str(r.markerId)),
              Jobs: num(r.count),
            }))}
          />
        </Section>
      )}
    </div>
  );
}

export function MyMarkingPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        These are the scripts that were given to you, and the ones you have finished. If you cannot
        mark one, hand it to a colleague.
      </Banner>
      <MyJobs pick={pick} />
    </div>
  );
}

function MyJobs({ pick }: { pick: StaffPick }) {
  const [n, bump] = useBump();
  const path = pick.assignmentId
    ? `${A.getAllocationsMine}?assignmentId=${encodeURIComponent(pick.assignmentId)}`
    : A.getAllocationsMine;
  const q = useGet<unknown>(path, [n]);
  const handIns = useHandIns(pick.assignmentId, n);
  const people = usePeopleMap();
  const act = useAction(bump);
  const [to, setTo] = useState("");
  const [moving, setMoving] = useState("");
  const rows = Array.isArray(q.data)
    ? (q.data as Rec[])
    : asArr<Rec>(q.data, "items", "allocations");
  const label = (sid: string) =>
    handIns.rows.find((h) => h.id === sid)?.label ?? `Hand-in ${sid.slice(0, 6)}`;
  const open = rows.filter((r) => str(r.status) === "allocated");
  const done = rows.length - open.length;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          <Tally
            items={[
              { k: "Given to me", v: rows.length },
              { k: "Still to mark", v: open.length, tone: open.length ? "warn" : "ok" },
              { k: "Marked", v: done, tone: "ok" },
            ]}
          />
          <Panel
            title={
              pick.assignment
                ? `My marking for “${pick.assignment.title}”`
                : "My marking, all assignments"
            }
          >
            {rows.length === 0 ? (
              <Empty>
                No marking has been given to you{pick.assignment ? " for this assignment" : ""}.
              </Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => {
                  const id = str(r.submissionId);
                  const role = str(r.role);
                  const key = `${id}-${role}`;
                  return (
                    <li key={key} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{label(id)}</p>
                          <p className="text-xs text-ink/60">
                            {role === "second" ? "Second marker" : "First marker"} ·{" "}
                            {str(r.status) === "allocated" ? "waiting for you" : "marked"}
                          </p>
                        </div>
                        {str(r.status) === "allocated" && (
                          <button
                            type="button"
                            className="min-h-[44px] rounded border border-line px-3 text-sm"
                            aria-expanded={moving === key}
                            onClick={() => setMoving(moving === key ? "" : key)}
                          >
                            Hand to someone else
                          </button>
                        )}
                      </div>
                      {moving === key && (
                        <div className="mt-3 space-y-2 border-t border-line pt-3">
                          <PersonPicker
                            labelText="Give it to"
                            value={to}
                            onChange={setTo}
                            people={people.markers}
                            ok={people.ok}
                            hint="Not the other marker of the same script."
                          />
                          <button
                            type="button"
                            disabled={!to || act.busy}
                            className="min-h-[44px] rounded bg-navy px-4 text-sm text-white disabled:opacity-50"
                            onClick={async () => {
                              const ok = await act.run(
                                A.postSubmissionsReallocate(id),
                                "POST",
                                { role: role === "second" ? "second" : "first", toMarkerId: to },
                                "Handed over.",
                              );
                              if (ok) {
                                setMoving("");
                                setTo("");
                              }
                            }}
                          >
                            Hand it over
                          </button>
                          {!to && (
                            <p className="text-xs text-ink/60">Choose who should take it first.</p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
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
          </Panel>
        </div>
      )}
    </Loaded>
  );
}

export function ReassignPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Use this when someone is away: pick any hand-in that is still waiting, say whether it is the
        first or second marking, and give it to another member of staff.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <ReassignForm key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function ReassignForm({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const people = usePeopleMap();
  const [sid, setSid] = useState("");
  const [role, setRole] = useState("first");
  const [to, setTo] = useState("");
  const act = useAction(bump);
  const problem = !sid ? "Choose the hand-in." : !to ? "Choose who takes it." : "";
  return (
    <FormCard
      title={`Move a marking job on “${a.title}”`}
      submit="Move it"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={async () => {
        const ok = await act.run(
          A.postSubmissionsReallocate(sid),
          "POST",
          { role, toMarkerId: to },
          "The job now belongs to the new marker.",
        );
        if (ok) {
          setSid("");
          setTo("");
        }
      }}
    >
      {problem && <p className="text-xs text-ink/60">Move is off because: {problem}</p>}
      <HandInPick assignmentId={a.id} value={sid} onChange={setSid} reloadKey={n} />
      <Select
        label="Which marking?"
        value={role}
        onChange={setRole}
        options={[
          { id: "first", label: "First marking" },
          { id: "second", label: "Second marking" },
        ]}
      />
      <PersonPicker
        labelText="New marker"
        value={to}
        onChange={setTo}
        people={people.markers}
        ok={people.ok}
      />
    </FormCard>
  );
}

export function DoubleMarkPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Record each marker’s own score on a hand-in. When the first and second marks are far apart,
        a third marker settles it. Scores are kept separately so nobody’s mark is overwritten.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <DoubleMarkWorkspace key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function DoubleMarkWorkspace({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const [sid, setSid] = useState("");
  const marks = useGet<unknown>(sid ? A.getSubmissionsDoubleMark(sid) : null, [sid, n]);
  const dis = useGet<unknown>(A.getAssignmentsDisagreements(a.id), [a.id, n]);
  const act = useAction(bump);
  const people = usePeopleMap();
  const handIns = useHandIns(a.id, n);
  const [num0, setNum0] = useState("1");
  const [score, setScore] = useState("");
  const [fb, setFb] = useState("");
  const s = Number(score);
  const problem = !sid
    ? "Choose the hand-in."
    : score === "" || !Number.isFinite(s)
      ? "Type the marker’s score."
      : s < 0 || (a.totalMarks > 0 && s > a.totalMarks)
        ? `The score must be between 0 and ${a.totalMarks || "the total"}.`
        : fb.length > 3000
          ? "Feedback is longer than 3000 letters."
          : "";
  const rows = Array.isArray(marks.data)
    ? (marks.data as Rec[])
    : asArr<Rec>(marks.data, "marks", "items");
  const summary = rec(marks.data);
  const disRows = Array.isArray(dis.data)
    ? (dis.data as Rec[])
    : asArr<Rec>(dis.data, "items", "rows");
  return (
    <div className="space-y-4">
      <FormCard
        title="Record a marker’s score"
        submit="Record this score"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            A.postSubmissionsDoubleMark(sid),
            "POST",
            { markerNumber: Number(num0), score: s, feedback: fb.trim() || null },
            "Score recorded.",
          );
          if (ok) {
            setScore("");
            setFb("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <HandInPick assignmentId={a.id} value={sid} onChange={setSid} reloadKey={n} />
        <Select
          label="Whose score is this?"
          value={num0}
          onChange={setNum0}
          options={[
            { id: "1", label: "First marker" },
            { id: "2", label: "Second marker" },
            { id: "3", label: "Third marker (settles a disagreement)" },
          ]}
        />
        <NumBox
          label="Score"
          value={score}
          onChange={setScore}
          min={0}
          max={a.totalMarks || undefined}
          step={0.5}
          suffix={a.totalMarks ? `out of ${a.totalMarks}` : undefined}
        />
        <Field
          label="Comment on the mark (optional)"
          value={fb}
          onChange={setFb}
          area
          rows={3}
          max={3000}
        />
      </FormCard>

      {sid && (
        <Section title="Marks recorded on this hand-in">
          <Loaded q={marks}>
            {() => (
              <div className="space-y-2">
                {str(summary.status) && (
                  <State tone={str(summary.status) === "agreed" ? "ok" : "warn"}>
                    {str(summary.status) === "agreed"
                      ? `The markers agree. Final mark: ${num(summary.final)}.`
                      : `Status: ${str(summary.status).replace(/_/g, " ")}.`}
                  </State>
                )}
                <AutoTable
                  caption="Marks on this hand-in"
                  rows={rows.map((r) => ({
                    Marker:
                      num(r.markerNumber) === 1
                        ? "First"
                        : num(r.markerNumber) === 2
                          ? "Second"
                          : "Third",
                    Score: num(r.score),
                    Person: nameOf(people.people, str(r.markerId ?? r.markedById)),
                    Comment: str(r.feedback),
                  }))}
                  empty="No one has recorded a score on this hand-in yet."
                />
              </div>
            )}
          </Loaded>
        </Section>
      )}

      <Section
        title="Hand-ins where the first and second mark need a third look"
        note="Only hand-ins with two marks and no third mark are listed."
      >
        <Loaded q={dis}>
          {() => (
            <div className="space-y-2">
              {disRows.length === 0 ? (
                <Empty>No disagreements waiting.</Empty>
              ) : (
                <ul className="space-y-2">
                  {disRows.map((d) => {
                    const id = str(d.submissionId);
                    const ms = asArr<Rec>(d.marks);
                    return (
                      <li
                        key={id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                      >
                        <span>
                          {handIns.rows.find((h) => h.id === id)?.label ??
                            `Hand-in ${id.slice(0, 6)}`}
                          <span className="ml-2 text-xs text-ink/60">
                            {ms.map((m) => `marker ${num(m.n)}: ${num(m.score)}`).join(" · ")}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="min-h-[44px] rounded border border-line px-3"
                          onClick={() => {
                            setSid(id);
                            setNum0("3");
                          }}
                        >
                          Record the third mark
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </Loaded>
      </Section>
    </div>
  );
}
