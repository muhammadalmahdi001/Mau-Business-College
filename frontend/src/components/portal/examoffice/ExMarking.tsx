// A61 EXO — question sets and marking: a different mix of questions for each candidate, who marks which script (with a second marker on a share), scripts that were auto-submitted, and marks that failed to reach the gradebook.
// Real routes (under /registry-exam-ops): POST /assessments/:id/sets/generate, GET|DELETE /assessments/:id/sets, POST /assessments/:id/marking/allocate, POST /marking/:id/reallocate,
// GET /marking/mine, GET /assessments/:id/marking/summary, POST /auto-submit/run, GET /auto-submit/history, GET /grade-sync/failures, POST /grade-sync/retry, POST /grade-sync/failures/:id/resolve.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, NumberField, label as words, num, rec, str } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, Tally, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select, TickGroup } from "../ui60";
import { AutoTable, intOr, rowsIn, tx } from "../ui61";

const OP = "/registry-exam-ops";
const MARKERS = [
  "TRAINER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "EXTERNAL_EXAMINER",
  "PROGRAMME_COORDINATOR",
];

function Sets({ id }: { id: string }) {
  const q = useGet<unknown>(`${OP}/assessments/${id}/sets`, [id]);
  const [size, setSize] = useState("20");
  const [seed, setSeed] = useState("");
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "sets", "items");
  const n = intOr(size);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Give each candidate their own set"
        note="Each candidate gets a different selection of questions drawn from the paper's rules. The same seed always gives the same sets, so you can reproduce them later."
        submit="Make the sets"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={n === null || n < 1 || seed.trim().length < 3}
        onSubmit={() =>
          act.run(
            `${OP}/assessments/${id}/sets/generate`,
            "POST",
            { size: n, seed: seed.trim() },
            "Sets made.",
          )
        }
      >
        <NumberField label="Questions in each set" value={size} onChange={setSize} min={1} />
        <Field
          label="Seed"
          value={seed}
          onChange={setSeed}
          max={60}
          hint="Any short phrase. Write it down; it reproduces the sets."
        />
        <TwoStep
          danger
          label="Clear all sets"
          sure="Yes, clear them"
          onYes={() =>
            act.run(`${OP}/assessments/${id}/sets`, "DELETE", undefined, "Sets cleared.")
          }
        />
      </FormCard>
      <Panel title="Sets made">
        <Loaded q={q}>
          {() => (
            <>
              <Tally items={[{ k: "Candidates with a set", v: String(rows.length) }]} />
              <AutoTable
                rows={rows}
                caption="Question sets"
                max={4}
                empty="No sets yet; every candidate sees the same paper."
              />
            </>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

function Allocation({ id }: { id: string }) {
  const sum = useGet<unknown>(`${OP}/assessments/${id}/marking/summary`, [id]);
  const mine = useGet<unknown>(`${OP}/marking/mine?assessmentId=${id}`, [id]);
  const dir = useDirectory();
  const [markers, setMarkers] = useState<string[]>([]);
  const [second, setSecond] = useState("10");
  const [open, setOpen] = useState("");
  const [role, setRole] = useState("first");
  const [to, setTo] = useState("");
  const act = useAction(() => {
    sum.reload();
    mine.reload();
    setOpen("");
  });
  const n = intOr(second);
  const staff = dir.people.filter((p) => MARKERS.includes(p.role) && p.active);
  const rows = rowsIn(sum.data, "allocations", "scripts", "items");
  const by = rowsIn(sum.data, "markers", "byMarker");
  return (
    <div className="space-y-4">
      <Aside>
        Scripts are shared out fairly among the markers you tick. A share of scripts also goes to a
        second marker, whose marks are compared with the first to check consistency.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Share out the scripts"
          submit="Allocate"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!markers.length || n === null || n < 0 || n > 100}
          onSubmit={() =>
            act.run(
              `${OP}/assessments/${id}/marking/allocate`,
              "POST",
              { markers, secondMarkPercent: n },
              "Scripts allocated.",
            )
          }
        >
          {dir.ok === false ? (
            <Banner>The list of markers is not available to your role.</Banner>
          ) : (
            <div className="max-h-56 overflow-y-auto border border-line">
              <TickGroup
                legend={`Markers (${markers.length} chosen)`}
                columns={1}
                value={markers}
                onChange={setMarkers}
                options={staff.map((p) => ({ id: p.id, label: p.label }))}
              />
            </div>
          )}
          <NumberField
            label="Share given to a second marker"
            suffix="%"
            value={second}
            onChange={setSecond}
            min={0}
            max={100}
          />
        </FormCard>
        <Panel title="Who has what">
          <Loaded q={sum}>
            {() => (
              <>
                <Tally
                  items={[
                    { k: "Scripts", v: String(num(rec(sum.data).total) || rows.length) },
                    { k: "Marked", v: String(num(rec(sum.data).marked) || "—") },
                  ]}
                />
                {by.length > 0 && <AutoTable rows={by} caption="Scripts by marker" max={5} />}
              </>
            )}
          </Loaded>
        </Panel>
      </div>
      <Panel title="Scripts allocated to me">
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={rowsIn(mine.data, "allocations", "scripts", "items")}
              empty="No scripts are allocated to you."
              title={(r) => tx(r, "code", "blindCode", "title") || "Script"}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "As", v: words(tx(r, "role")) },
                { k: "Assessment", v: tx(r, "assessmentTitle") },
              ]}
            />
          )}
        </Loaded>
      </Panel>
      {rows.length > 0 && (
        <Panel title="Move a script to another marker">
          <ItemList
            rows={rows.slice(0, 40)}
            title={(r) => tx(r, "code", "blindCode") || `Script ${idOf(r).slice(0, 6)}`}
            status={(r) => tx(r, "status")}
            meta={(r) => [
              {
                k: "First marker",
                v: dir.people.find((p) => p.id === str(r.firstMarkerId))?.email ?? "",
              },
              {
                k: "Second marker",
                v: dir.people.find((p) => p.id === str(r.secondMarkerId))?.email ?? "",
              },
            ]}
            actions={(r) => (
              <button
                type="button"
                className="text-sm text-navy underline"
                onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
              >
                Move it
              </button>
            )}
            body={(r) =>
              open === idOf(r) ? (
                <div className="space-y-2 border-t border-line pt-2">
                  <Select
                    label="Which marker"
                    value={role}
                    onChange={setRole}
                    options={[
                      { id: "first", label: "First marker" },
                      { id: "second", label: "Second marker" },
                    ]}
                  />
                  <PersonPicker
                    labelText="New marker"
                    value={to}
                    onChange={setTo}
                    people={staff}
                    ok={dir.ok}
                  />
                  <Go
                    busy={act.busy}
                    disabled={!to}
                    onClick={() =>
                      act.run(
                        `${OP}/marking/${idOf(r)}/reallocate`,
                        "POST",
                        { role, toMarkerId: to },
                        "Script moved.",
                      )
                    }
                  >
                    Move it
                  </Go>
                </div>
              ) : null
            }
          />
        </Panel>
      )}
    </div>
  );
}

function AutoSubmit() {
  const h = useGet<unknown>(`${OP}/auto-submit/history`);
  const act = useAction(h.reload);
  return (
    <Panel
      title="Sittings that ran out of time"
      note="When a candidate's time ends without them pressing Submit, the system submits what they had. This normally runs by itself; run it by hand if you see sittings stuck open."
      action={
        <Go
          quiet
          busy={act.busy}
          onClick={() =>
            act.run(`${OP}/auto-submit/run`, "POST", undefined, "Checked for expired sittings.")
          }
        >
          Check now
        </Go>
      }
    >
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
      <Loaded q={h}>
        {() => (
          <AutoTable
            rows={rowsIn(h.data, "history", "runs", "items")}
            caption="Automatic submissions"
            max={5}
            empty="Nothing has been submitted automatically."
          />
        )}
      </Loaded>
    </Panel>
  );
}

function GradeSync() {
  const q = useGet<unknown>(`${OP}/grade-sync/failures`);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setNote("");
  });
  const rows = rowsIn(q.data, "failures", "items");
  return (
    <Panel
      title="Marks that did not reach the gradebook"
      note="A mark was recorded but could not be copied to the gradebook. Retrying fixes most; the rest can be settled by hand with a note."
      action={
        <Go
          quiet
          busy={act.busy}
          onClick={() =>
            act.run(
              `${OP}/grade-sync/retry`,
              "POST",
              undefined,
              "Retried every failure that is due.",
            )
          }
        >
          Retry the due ones
        </Go>
      }
    >
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="Every mark reached the gradebook."
            tone={() => "warn"}
            title={(r) => tx(r, "studentName", "title", "assessmentTitle") || "A mark"}
            status={(r) => tx(r, "status")}
            meta={(r) => [
              { k: "Why", v: tx(r, "error", "reason", "message") },
              { k: "Tries", v: String(num(r.attempts) || "") },
              { k: "Failed", v: stampOf(r.createdAt) },
            ]}
            actions={(r) =>
              str(r.status) !== "resolved" && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                >
                  Settle by hand
                </button>
              )
            }
            body={(r) =>
              open === idOf(r) ? (
                <div className="space-y-2 border-t border-line pt-2">
                  <Field
                    label="What you did"
                    value={note}
                    onChange={setNote}
                    max={300}
                    hint="For example: entered the mark in the gradebook by hand."
                  />
                  <Go
                    busy={act.busy}
                    disabled={note.trim().length < 5}
                    onClick={() =>
                      act.run(
                        `${OP}/grade-sync/failures/${idOf(r)}/resolve`,
                        "POST",
                        { note: note.trim() },
                        "Marked as settled.",
                      )
                    }
                  >
                    Mark as settled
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
  );
}

export default function ExMarking({ assessmentId }: { assessmentId: string }) {
  const [part, setPart] = useState("alloc");
  return (
    <div className="space-y-5">
      <Select
        label="Work on"
        value={part}
        onChange={setPart}
        options={[
          { id: "alloc", label: "Who marks which script" },
          { id: "sets", label: "Question sets" },
          { id: "auto", label: "Auto-submitted sittings" },
          { id: "sync", label: "Gradebook failures" },
        ]}
      />
      {part === "alloc" && <Allocation id={assessmentId} />}
      {part === "sets" && <Sets id={assessmentId} />}
      {part === "auto" && <AutoSubmit />}
      {part === "sync" && <GradeSync />}
    </div>
  );
}
