// A64 ASN — working through one hand-in: mark it against the guide, comment on exact passages, and leave spoken or filmed feedback.
// Real routes (under /registry-assignments): GET /assignments/:id/guide, POST /submissions/:id/mark-guide,
// GET|POST /submissions/:id/inline-comments, DELETE /inline-comments/:id, GET|POST /submissions/:id/audio-feedback, GET|POST /submissions/:id/video-feedback.
import { useEffect, useMemo, useRef, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Empty, asArr, clip, num, rec, str, type Rec } from "../ui57";
import { Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, Stat, Stats } from "../ui62";
import {
  HandInPick,
  NeedAssignment,
  RecordingUpload,
  mmss,
  useBump,
  type Recording,
  type StaffAssignment,
  type StaffPick,
} from "./asnShared";
import { A } from "./asnRoutes";

type GuideItem = { id: string; text: string; marks: number; guidance: string };

function readGuide(d: unknown): GuideItem[] {
  const g = rec(d);
  return asArr<Rec>(g.items ?? d).map((it) => ({
    id: str(it.id),
    text: str(it.text),
    marks: num(it.marks),
    guidance: str(it.guidance),
  }));
}

export function MarkWithGuidePanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Mark a hand-in line by line against the guide. The system adds the lines up, takes off any
        late penalty and saves the mark. If the assignment has no guide yet, write one on the
        “Marking guide” tab first.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <GuideMarking key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function GuideMarking({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const guideQ = useGet<unknown>(A.getAssignmentsGuide(a.id), [a.id]);
  const [sid, setSid] = useState("");
  const [awards, setAwards] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");
  const act = useAction(bump);
  const [outcome, setOutcome] = useState<Rec | null>(null);
  const guide = useMemo(() => readGuide(guideQ.data), [guideQ.data]);

  useEffect(() => {
    setAwards({});
    setOutcome(null);
  }, [sid]);

  const total = guide.reduce((s, g) => s + (Number(awards[g.id]) || 0), 0);
  const possible = guide.reduce((s, g) => s + g.marks, 0);
  const over = guide.find(
    (g) => awards[g.id] !== undefined && awards[g.id] !== "" && Number(awards[g.id]) > g.marks,
  );
  const missing = guide.filter((g) => awards[g.id] === undefined || awards[g.id] === "");
  const negative = guide.find((g) => Number(awards[g.id]) < 0);
  const problem = !sid
    ? "Choose the hand-in."
    : guide.length === 0
      ? "This assignment has no marking guide."
      : over
        ? `Line ${over.id} is out of ${over.marks}.`
        : negative
          ? `Line ${negative.id} cannot be below 0.`
          : missing.length
            ? `Give a mark (0 is allowed) for ${missing.length} more line${missing.length === 1 ? "" : "s"}.`
            : feedback.length > 5000
              ? "Feedback is over 5000 letters."
              : "";

  return (
    <Loaded q={guideQ}>
      {() => (
        <div className="space-y-4">
          {guide.length === 0 && (
            <State tone="warn">
              This assignment has no marking guide yet, so it cannot be marked here.
            </State>
          )}
          <Panel title="Pick the hand-in">
            <HandInPick assignmentId={a.id} value={sid} onChange={setSid} reloadKey={n} />
          </Panel>
          {sid && guide.length > 0 && (
            <>
              <Stats>
                <Stat label="Marks so far" value={total} />
                <Stat label="Possible" value={possible} />
                <Stat
                  label="Lines left"
                  value={missing.length}
                  tone={missing.length ? "warn" : "ok"}
                />
              </Stats>
              <FormCard
                title="Marking sheet"
                submit="Save this mark"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={!!problem}
                onSubmit={async () => {
                  const ok = await act.run(
                    A.postSubmissionsMarkGuide(sid),
                    "POST",
                    {
                      awards: guide.map((g) => ({ id: g.id, marks: Number(awards[g.id]) })),
                      feedback: feedback.trim() || null,
                    },
                    "Mark saved.",
                  );
                  if (ok) setOutcome({ total, possible });
                }}
              >
                {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
                <div className="space-y-3">
                  {guide.map((g) => (
                    <div key={g.id} className="rounded border border-line bg-white p-3">
                      <p className="text-sm font-medium">
                        {g.id} · {g.text}
                      </p>
                      {g.guidance && <p className="text-xs text-ink/60">Look for: {g.guidance}</p>}
                      <div className="mt-2 max-w-[12rem]">
                        <NumBox
                          label={`Marks for ${g.id}`}
                          value={awards[g.id] ?? ""}
                          onChange={(v) => setAwards({ ...awards, [g.id]: v })}
                          min={0}
                          max={g.marks}
                          step={0.5}
                          suffix={`of ${g.marks}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <Field
                  label="Comment to the learner (optional)"
                  value={feedback}
                  onChange={setFeedback}
                  area
                  rows={4}
                  max={5000}
                />
              </FormCard>
              {outcome && (
                <State tone="ok">
                  Saved. Lines add up to {num(outcome.total)} of {num(outcome.possible)}; the system
                  applies any late penalty to the final mark.
                </State>
              )}
            </>
          )}
        </div>
      )}
    </Loaded>
  );
}

/* ---------- comments on exact passages ---------- */

type Pass = { start: number; end: number };

function offsetsIn(root: HTMLElement): Pass | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(root);
  pre.setEnd(r.startContainer, r.startOffset);
  const start = pre.toString().length;
  return { start, end: start + r.toString().length };
}

export function InlineCommentsPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Select the words you want to comment on in the learner’s answer, write your comment, and add
        it. The learner sees it beside those exact words and can mark it as dealt with.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <InlineWork key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function InlineWork({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const [sid, setSid] = useState("");
  const detail = useGet<unknown>(sid ? `/assignments/submissions/${sid}` : null, [sid]);
  const list = useGet<unknown>(sid ? A.getSubmissionsInlineComments(sid) : null, [sid, n]);
  const act = useAction(bump);
  const box = useRef<HTMLDivElement>(null);
  const [pass, setPass] = useState<Pass | null>(null);
  const [comment, setComment] = useState("");
  const text = str(rec(detail.data).textAnswer ?? rec(detail.data).text);
  const comments = Array.isArray(list.data)
    ? (list.data as Rec[])
    : asArr<Rec>(list.data, "items", "comments");
  const problem = !sid
    ? "Choose the hand-in."
    : !text
      ? "This hand-in has no written answer to comment on."
      : !pass
        ? "Select the words you are commenting on."
        : !comment.trim()
          ? "Write your comment."
          : comment.length > 1000
            ? "Keep the comment under 1000 letters."
            : "";

  return (
    <div className="space-y-4">
      <Panel title="Pick the hand-in">
        <HandInPick
          assignmentId={a.id}
          value={sid}
          onChange={(v) => {
            setSid(v);
            setPass(null);
          }}
          reloadKey={n}
        />
      </Panel>
      {sid && (
        <Loaded q={detail}>
          {() => (
            <Section title="The learner’s answer" note="Drag across words to select them.">
              {text ? (
                <div
                  ref={box}
                  tabIndex={0}
                  className="max-h-80 overflow-auto whitespace-pre-wrap rounded border border-line bg-white p-3 text-sm leading-relaxed"
                  onMouseUp={() => box.current && setPass(offsetsIn(box.current))}
                  onKeyUp={() => box.current && setPass(offsetsIn(box.current))}
                  aria-label="Learner's written answer"
                >
                  {text}
                </div>
              ) : (
                <Empty>This hand-in has no written answer, only files.</Empty>
              )}
              {pass && (
                <p className="text-xs text-ink/70">
                  Selected: “{clip(text.slice(pass.start, pass.end), 120)}” (letters{" "}
                  {pass.start + 1}–{pass.end})
                </p>
              )}
            </Section>
          )}
        </Loaded>
      )}
      {sid && text && (
        <FormCard
          title="Add a comment"
          submit="Add the comment"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            if (!pass) return;
            const ok = await act.run(
              A.postSubmissionsInlineComments(sid),
              "POST",
              { start: pass.start, end: pass.end, comment: comment.trim() },
              "Comment added.",
            );
            if (ok) {
              setComment("");
              setPass(null);
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
          <Field
            label="Your comment"
            value={comment}
            onChange={setComment}
            area
            rows={3}
            max={1000}
          />
        </FormCard>
      )}
      {sid && (
        <Section title={`Comments on this hand-in (${comments.length})`}>
          <Loaded q={list}>
            {() =>
              comments.length === 0 ? (
                <Empty>No comments yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {comments.map((c) => {
                    const s0 = num(c.start);
                    const e0 = num(c.end);
                    return (
                      <li
                        key={str(c.id)}
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        {text && (
                          <p className="text-xs italic text-ink/60">
                            “{clip(text.slice(s0, e0), 140)}”
                          </p>
                        )}
                        <p className="mt-1">{str(c.comment)}</p>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-ink/60">
                            {c.resolved === true
                              ? "Learner marked this as dealt with"
                              : "Waiting for the learner"}
                          </span>
                          <TwoStep
                            label="Delete"
                            sure="Yes, delete it"
                            danger
                            onYes={() =>
                              void act.run(
                                A.deleteInlineComments(str(c.id)),
                                "DELETE",
                                undefined,
                                "Comment deleted.",
                              )
                            }
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}

/* ---------- recorded feedback ---------- */

type Mode = "audio" | "video";

export function RecordedFeedbackPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Some feedback is easier to say than to write. Send a short recording and it appears on the
        learner’s hand-in next to your written comments.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <RecordedWork key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function RecordedWork({ a }: { a: StaffAssignment }) {
  const [n, bump] = useBump();
  const [sid, setSid] = useState("");
  const [mode, setMode] = useState<Mode>("audio");
  const [rec1, setRec1] = useState<Recording | null>(null);
  const [note, setNote] = useState("");
  const act = useAction(bump);
  const audio = useGet<unknown>(sid ? A.getSubmissionsAudioFeedback(sid) : null, [sid, n]);
  const video = useGet<unknown>(sid ? A.getSubmissionsVideoFeedback(sid) : null, [sid, n]);
  const problem = !sid
    ? "Choose the hand-in."
    : !rec1
      ? `Choose the ${mode} file.`
      : rec1.seconds < 1
        ? "Type how long the recording is."
        : note.length > 500
          ? "The note is over 500 letters."
          : "";
  const aRows = Array.isArray(audio.data)
    ? (audio.data as Rec[])
    : asArr<Rec>(audio.data, "items", "feedback");
  const vRows = Array.isArray(video.data)
    ? (video.data as Rec[])
    : asArr<Rec>(video.data, "items", "feedback");
  return (
    <div className="space-y-4">
      <Panel title="Pick the hand-in">
        <HandInPick assignmentId={a.id} value={sid} onChange={setSid} reloadKey={n} />
      </Panel>
      <FormCard
        title="Send recorded feedback"
        submit="Send the recording"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (!rec1) return;
          const path =
            mode === "audio"
              ? A.postSubmissionsAudioFeedback(sid)
              : A.postSubmissionsVideoFeedback(sid);
          const ok = await act.run(
            path,
            "POST",
            {
              mediaAssetId: rec1.assetId,
              durationSeconds: rec1.seconds,
              note: note.trim() || null,
            },
            "Recording sent.",
          );
          if (ok) {
            setRec1(null);
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Select
          label="Kind of recording"
          value={mode}
          onChange={(v) => {
            setMode(v as Mode);
            setRec1(null);
          }}
          options={[
            { id: "audio", label: "Spoken (audio)" },
            { id: "video", label: "Filmed (video)" },
          ]}
        />
        <RecordingUpload
          kind={mode}
          courseId={a.courseId}
          value={rec1}
          onChange={setRec1}
          label={mode === "audio" ? "Audio file" : "Video file"}
        />
        <Field label="A line to go with it (optional)" value={note} onChange={setNote} max={500} />
      </FormCard>
      {sid && (
        <Section title="Already sent on this hand-in">
          <Tally
            items={[
              { k: "Audio", v: aRows.length },
              { k: "Video", v: vRows.length },
            ]}
          />
          <FeedbackTable caption="Audio feedback" rows={aRows} q={audio} />
          <FeedbackTable caption="Video feedback" rows={vRows} q={video} />
        </Section>
      )}
    </div>
  );
}

export function FeedbackTable({
  caption,
  rows,
  q,
}: {
  caption: string;
  rows: Rec[];
  q: { data: unknown | null; err: string; busy: boolean; reload: () => void };
}) {
  return (
    <Loaded q={q}>
      {() => (
        <AutoTable
          caption={caption}
          rows={rows.map((r) => ({
            Length: mmss(r.durationSeconds),
            Note: str(r.note),
            Sent: str(r.createdAt),
          }))}
          empty="Nothing sent yet."
        />
      )}
    </Loaded>
  );
}
