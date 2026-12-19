// A52 — attendance disputes: read the student's reason and evidence, take it for review, then uphold (and say what the record becomes) or dismiss with a note.
// Real routes: /registry-attendance/disputes, /disputes/:id/review, /disputes/:id/decide, /evidence?disputeId=. Used by the trainer desk (one class) and the staff casework desk (all).
import { useState } from "react";
import { PortalSection } from "./Primitives";
import { Loaded, Notice, Row, useAction, useGet } from "./ui51";
import { Pick, Records, asRows, type Rec } from "./ui52";

const STATUS = [
  { id: "", label: "All" },
  { id: "open", label: "Waiting" },
  { id: "under_review", label: "Under review" },
  { id: "upheld", label: "Upheld" },
  { id: "dismissed", label: "Dismissed" },
];
const BECOMES = [
  { id: "PRESENT", label: "Present" },
  { id: "LATE", label: "Late" },
  { id: "EXCUSED", label: "Excused" },
  { id: "ABSENT", label: "Absent" },
];

function Evidence({ id }: { id: string }) {
  const q = useGet<unknown>(`/registry-attendance/evidence?disputeId=${id}`, [id]);
  return (
    <Loaded q={q}>
      {(d) => (
        <Records
          rows={asRows(d)}
          skip={["correctionRequestId", "excuseRequestId", "disputeId", "courseId", "addedById"]}
          empty={<p className="text-sm text-ink/70">No evidence attached.</p>}
        />
      )}
    </Loaded>
  );
}

function Decide({ id, onDone }: { id: string; onDone: (msg: string) => void }) {
  const [outcome, setOutcome] = useState("upheld");
  const [to, setTo] = useState("PRESENT");
  const [note, setNote] = useState("");
  const act = useAction(() =>
    onDone(
      outcome === "upheld"
        ? "Upheld. The attendance record was changed."
        : "Dismissed. The record stands.",
    ),
  );
  return (
    <form
      className="mt-2 space-y-2 border-t border-line pt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(
          `/registry-attendance/disputes/${id}/decide`,
          "POST",
          { outcome, ...(outcome === "upheld" ? { toStatus: to } : {}), note },
          outcome === "upheld" ? "Upheld. The attendance record was changed." : "Dismissed.",
        );
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Pick
          label="Decision"
          value={outcome}
          onChange={setOutcome}
          options={[
            { id: "upheld", label: "Uphold: the record was wrong" },
            { id: "dismissed", label: "Dismiss: the record stands" },
          ]}
          none="Choose…"
          required
        />
        {outcome === "upheld" && (
          <Pick
            label="The record becomes"
            value={to}
            onChange={setTo}
            options={BECOMES}
            none="Choose…"
            required
          />
        )}
      </div>
      <Row label="Reason for the decision" hint="The student will see this. Up to 500 characters.">
        {(i) => (
          <textarea
            id={i}
            className="input w-full"
            rows={2}
            required
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Row>
      <Notice msg={act.msg} err={act.err} />
      <button className="btn-primary disabled:opacity-50" disabled={act.busy || !note.trim()}>
        Save decision
      </button>
    </form>
  );
}

export default function AttendanceDisputeDesk({
  courseId,
  courses,
}: {
  courseId?: string;
  courses?: { id: string; label: string }[];
}) {
  const [status, setStatus] = useState("open");
  const [course, setCourse] = useState(courseId ?? "");
  const [open, setOpen] = useState("");
  const need = !!courses && !course;
  const qs = [status && `status=${status}`, course && `courseId=${course}`]
    .filter(Boolean)
    .join("&");
  const list = useGet<unknown>(need ? null : `/registry-attendance/disputes${qs ? `?${qs}` : ""}`, [
    status,
    course,
  ]);
  const [flash, setFlash] = useState("");
  const act = useAction(() => {
    list.reload();
    setOpen("");
  });
  return (
    <PortalSection title="Attendance disputes">
      <div className="mb-3 grid max-w-2xl gap-3 sm:grid-cols-2">
        {courses && <Pick label="Class" value={course} onChange={setCourse} options={courses} />}
        <Pick
          label="Show"
          value={status}
          onChange={setStatus}
          options={STATUS.filter((s) => s.id)}
          none="All"
        />
      </div>
      <Notice msg={act.msg} err={act.err} />
      {flash && (
        <p role="status" className="mb-2 text-sm text-green-800">
          {flash}
        </p>
      )}
      {need ? (
        <p className="text-sm text-ink/70">Choose a class to see its disputes.</p>
      ) : (
        <Loaded q={list}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["reviewerId", "correctionRequestId", "decidedById"]}
              empty={<p className="text-sm text-ink/70">No disputes with this status.</p>}
              actions={(r: Rec) => {
                const id = String(r.id);
                const s = String(r.status);
                return (
                  <>
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === id ? "" : id)}
                    >
                      {open === id ? "Close" : "Evidence and decision"}
                    </button>
                    {s === "open" && (
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={act.busy}
                        onClick={() =>
                          void act.run(
                            `/registry-attendance/disputes/${id}/review`,
                            "POST",
                            undefined,
                            "Taken for review.",
                          )
                        }
                      >
                        Take for review
                      </button>
                    )}
                    {open === id && (
                      <div className="basis-full">
                        <Evidence id={id} />
                        {s === "under_review" ? (
                          <Decide
                            id={id}
                            onDone={(m) => {
                              setFlash(m);
                              list.reload();
                              setOpen("");
                            }}
                          />
                        ) : (
                          <p className="mt-2 text-xs text-ink/60">
                            {s === "open"
                              ? "Take it for review before deciding."
                              : "This dispute is closed."}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                );
              }}
            />
          )}
        </Loaded>
      )}
    </PortalSection>
  );
}
