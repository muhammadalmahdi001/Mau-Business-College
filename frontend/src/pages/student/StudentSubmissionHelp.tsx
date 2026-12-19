// A52 — help with a hand-in: ask for late work to be accepted, add a recording, take a hand-in back, and keep a private copy of a draft.
// Real routes: /assignments/course/:id (the student's own cards) and /registry-assignments (ASN014, ASN022, ASN023, ASN028). Nothing here asks for an ID.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import { Link } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
  when,
  words,
} from "../../components/portal/ui51";
import {
  FileUpload,
  Pick,
  Records,
  asRows,
  mediaSeconds,
  type Uploaded,
} from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const R = "/registry-assignments";
type Course = { courseId: string; title: string };
type Card = {
  id: string;
  title: string;
  dueAt: string;
  effectiveDueAt: string;
  cutoffAt: string | null;
  lateMode: string;
  allowFiles: boolean;
  allowText: boolean;
  allowedKinds: string[];
  window: { state: "NOT_OPEN" | "OPEN" | "LATE" | "CLOSED"; reason: string; penaltyPct: number };
  mine: {
    id: string;
    isDraft: boolean;
    isLate: boolean;
    submittedAt: string;
    graded: boolean;
  } | null;
};
type Draft = { text: string | null; revision: number; savedAt: string } | null;
const TABS = [
  { id: "late", label: "Late work" },
  { id: "audio", label: "Add a recording" },
  { id: "withdraw", label: "Take a hand-in back" },
  { id: "copy", label: "My draft copy" },
];
const stateTone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "OPEN" ? "ok" : s === "LATE" ? "warn" : s === "CLOSED" ? "danger" : "neutral";

function Late({ a }: { a: Card }) {
  const mine = useGet<unknown>(`${R}/late-requests/mine`);
  const act = useAction(mine.reload);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const rows = asRows(mine.data).filter((r) => String(r.assignmentId) === a.id);
  return (
    <>
      <PortalSection title="Ask for late work to be accepted">
        <p className="mb-2 max-w-2xl text-sm text-ink/70">
          Use this when the deadline has passed. Up to a week late, your trainer decides; after
          that, the registry decides. Explain why in a couple of sentences.
        </p>
        {a.window.state !== "CLOSED" && (
          <p className="mb-2 text-sm text-amber-800">
            {a.window.state === "OPEN"
              ? "The deadline has not passed, so you can hand in normally."
              : a.window.reason}
          </p>
        )}
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${R}/assignments/${a.id}/late-request`,
                "POST",
                { reason, ...(note ? { evidenceNote: note } : {}) },
                "Request sent. You will be told the decision.",
              )
            ) {
              setReason("");
              setNote("");
            }
          }}
        >
          <Row label="Why is your work late?" hint="At least 20 characters.">
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                minLength={20}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <Row
            label="Evidence you can show (optional)"
            hint="For example: a clinic letter, a power-cut notice. Say what it is; staff may ask to see it."
          >
            {(id) => (
              <input
                id={id}
                className="input w-full"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || reason.trim().length < 20}
          >
            Send request
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My requests for this assignment">
        <Loaded q={mine}>
          {() => (
            <Records
              rows={rows}
              skip={["assignmentId", "studentUserId", "tier"]}
              empty={<p className="text-sm text-ink/70">No requests for this assignment.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Audio({ a }: { a: Card }) {
  const audio = useGet<unknown>(a.mine ? `${R}/submissions/${a.mine.id}/audio` : null, [
    a.mine?.id,
  ]);
  const act = useAction(audio.reload);
  const [up, setUp] = useState<{ f: Uploaded; secs: number } | null>(null);
  const [tr, setTr] = useState("");
  const [secs, setSecs] = useState("");
  const allowed =
    a.allowFiles &&
    (a.allowedKinds.length === 0 || a.allowedKinds.map((k) => k.toLowerCase()).includes("audio"));
  if (!allowed)
    return (
      <PortalSection title="Add a recording">
        <p className="text-sm text-ink/70">
          This assignment does not accept audio. Check the instructions in the assignment centre.
        </p>
      </PortalSection>
    );
  const length = secs !== "" ? Number(secs) : (up?.secs ?? 0);
  return (
    <>
      <PortalSection title="Add a recording to your hand-in">
        {!a.mine && (
          <p className="mb-2 max-w-2xl text-sm text-amber-800" role="status">
            Save a draft or hand in first in the{" "}
            <Link to="/student/assignments" className="underline">
              assignment centre
            </Link>
            , then come back to add the recording.
          </p>
        )}
        <div className="max-w-2xl space-y-3">
          <FileUpload
            label="Choose the recording"
            accept="audio/*"
            hint="MP3, M4A, WAV, WebM, OGG or AAC. At most 10 MB and 15 minutes; up to 3 recordings."
            onDone={async (f, file) => setUp({ f, secs: await mediaSeconds(file) })}
          />
          {up && (
            <>
              <Row
                label="Length in seconds"
                hint={
                  up.secs
                    ? `Read from the file: ${up.secs} seconds.`
                    : "Your browser could not read the length. Type it."
                }
              >
                {(id) => (
                  <input
                    id={id}
                    type="number"
                    min={1}
                    max={900}
                    className="input w-40"
                    value={secs !== "" ? secs : up.secs || ""}
                    onChange={(e) => setSecs(e.target.value)}
                  />
                )}
              </Row>
              <Row label="Written version of what you said (optional)">
                {(id) => (
                  <textarea
                    id={id}
                    className="input w-full"
                    rows={3}
                    maxLength={20000}
                    value={tr}
                    onChange={(e) => setTr(e.target.value)}
                  />
                )}
              </Row>
              <Notice msg={act.msg} err={act.err} />
              <button
                type="button"
                className="btn-primary disabled:opacity-50"
                disabled={act.busy || !a.mine || length < 1}
                onClick={async () => {
                  if (
                    await act.run(
                      `${R}/assignments/${a.id}/audio`,
                      "POST",
                      {
                        mediaAssetId: up.f.id,
                        durationSeconds: length,
                        ...(tr ? { transcript: tr } : {}),
                      },
                      "Recording added to your hand-in.",
                    )
                  ) {
                    setUp(null);
                    setTr("");
                    setSecs("");
                  }
                }}
              >
                Add to my hand-in
              </button>
            </>
          )}
        </div>
      </PortalSection>
      {a.mine && (
        <PortalSection title="Recordings on my hand-in">
          <Loaded q={audio}>
            {(d) => (
              <Records
                rows={asRows(d)}
                skip={["mediaAssetId", "submissionId", "mimeType"]}
                empty={<p className="text-sm text-ink/70">No recordings yet.</p>}
              />
            )}
          </Loaded>
        </PortalSection>
      )}
    </>
  );
}

function Withdraw({ a, onDone }: { a: Card; onDone: () => void }) {
  const act = useAction(onDone);
  const [reason, setReason] = useState("");
  const m = a.mine;
  const can = !!m && !m.isDraft && !m.graded && a.window.state !== "CLOSED";
  return (
    <PortalSection title="Take my hand-in back">
      {!m ? (
        <EmptyState title="You have not handed in" hint="There is nothing to take back." />
      ) : m.graded ? (
        <p className="text-sm text-ink/70">
          This work has been marked, so it cannot be taken back. You can appeal the mark instead.
        </p>
      ) : m.isDraft ? (
        <p className="text-sm text-ink/70">This is still a draft; nothing has been handed in.</p>
      ) : (
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await confirmAction(
                "Take this hand-in back? It returns to a draft and you will need to hand in again before the deadline.",
              )
            )
              await act.run(
                `${R}/submissions/${m.id}/withdraw`,
                "POST",
                { reason },
                "Hand-in taken back. It is now a draft.",
              );
          }}
        >
          <p className="text-sm">
            Handed in {when(m.submittedAt)}
            {m.isLate ? " (late)" : ""}. Your text is kept as a draft.{" "}
            {can ? "" : "The deadline has passed, so the server may refuse."}
          </p>
          <Row label="Why are you taking it back?" hint="Up to 300 characters.">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                required
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !reason.trim()}>
            Take it back
          </button>
        </form>
      )}
    </PortalSection>
  );
}

function Copy({ a }: { a: Card }) {
  const draft = useGet<Draft>(`${R}/assignments/${a.id}/draft-copy`, [a.id]);
  const act = useAction(draft.reload);
  const [text, setText] = useState<string | null>(null);
  return (
    <PortalSection title="My private draft copy">
      <p className="mb-2 max-w-2xl text-sm text-ink/70">
        A safe copy of your answer that is not handed in. Two open tabs cannot overwrite each other:
        if the copy changed elsewhere, you will be asked to reload.
      </p>
      <Loaded q={draft} empty={null}>
        {(d) => {
          const v = text ?? d?.text ?? "";
          return (
            <form
              className="max-w-2xl space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await act.run(
                    `${R}/assignments/${a.id}/draft-copy`,
                    "PUT",
                    { text: v, ...(d ? { expectedRevision: d.revision } : {}) },
                    "Draft copy saved.",
                  )
                )
                  setText(null);
              }}
            >
              <Row label="Your answer so far">
                {(id) => (
                  <textarea
                    id={id}
                    className="input w-full"
                    rows={10}
                    maxLength={200000}
                    value={v}
                    onChange={(e) => setText(e.target.value)}
                  />
                )}
              </Row>
              {d && (
                <p className="text-xs text-ink/60">
                  Saved {when(d.savedAt)} (version {d.revision}).
                </p>
              )}
              <Notice msg={act.msg} err={act.err} />
              <div className="flex gap-3">
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={act.busy || !a.allowText}
                >
                  Save copy
                </button>
                {d && (
                  <button
                    type="button"
                    className="text-sm text-red-800 underline"
                    onClick={async () =>
                      (await confirmAction("Delete your draft copy?")) &&
                      void act
                        .run(
                          `${R}/assignments/${a.id}/draft-copy`,
                          "DELETE",
                          undefined,
                          "Draft copy deleted.",
                        )
                        .then(() => setText(null))
                    }
                  >
                    Delete copy
                  </button>
                )}
              </div>
              {!a.allowText && (
                <p className="text-xs text-amber-800">
                  This assignment does not take written answers.
                </p>
              )}
            </form>
          );
        }}
      </Loaded>
    </PortalSection>
  );
}

export default function StudentSubmissionHelp() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("late");
  const [course, setCourse] = useState("");
  const [aid, setAid] = useState("");
  const courses = useGet<Course[]>("/me/courses");
  const cards = useGet<Card[]>(course ? `/assignments/course/${course}` : null, [course]);
  const a = (cards.data ?? []).find((c) => c.id === aid) ?? null;
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Submission help</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Missed a deadline, want to add a recording, or need to take a hand-in back? Pick the
        assignment first.
      </p>
      <div className="mt-4 grid max-w-3xl gap-3 sm:grid-cols-2">
        <Pick
          label="Course"
          value={course}
          onChange={(v) => {
            setCourse(v);
            setAid("");
          }}
          options={(courses.data ?? []).map((c) => ({ id: c.courseId, label: c.title }))}
        />
        <Pick
          label="Assignment"
          value={aid}
          onChange={setAid}
          options={(cards.data ?? []).map((c) => ({
            id: c.id,
            label: `${c.title} · due ${when(c.effectiveDueAt ?? c.dueAt)}`,
          }))}
          hint={
            course && !cards.busy && (cards.data ?? []).length === 0
              ? "No published assignments in this course."
              : undefined
          }
        />
      </div>
      {a && (
        <p className="mt-3 text-sm">
          {a.title}: <Badge tone={stateTone(a.window.state)}>{words(a.window.state)}</Badge>{" "}
          <span className="text-ink/70">{a.window.reason}</span>
        </p>
      )}
      {!a ? (
        <div className="mt-6">
          <EmptyState
            title="Choose an assignment"
            hint="Pick a course, then an assignment, to see what you can do."
          />
        </div>
      ) : (
        <>
          <div className="mt-4">
            <Tabs tabs={TABS} value={tab} onChange={setTab} label="Submission help" />
          </div>
          <TabPanel id={tab}>
            {tab === "late" && <Late a={a} />}
            {tab === "audio" && <Audio a={a} />}
            {tab === "withdraw" && <Withdraw a={a} onDone={cards.reload} />}
            {tab === "copy" && <Copy a={a} />}
          </TabPanel>
        </>
      )}
      <RelatedTools area="submissions" />
    </PortalShell>
  );
}
