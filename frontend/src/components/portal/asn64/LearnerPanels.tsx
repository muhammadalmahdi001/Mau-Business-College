// A64 ASN — the learner's side of coursework: a draft that is kept safely, asking for late work to be accepted, taking a hand-in back,
// adding a spoken or filmed answer, reading feedback, and group sign-off before a group hand-in.
// Real routes (under /registry-assignments): GET|PUT|DELETE /assignments/:id/draft-copy, POST /assignments/:id/late-request, GET /late-requests/mine,
// POST /submissions/:id/withdraw, POST /assignments/:id/audio, POST /assignments/:id/video, GET /submissions/:id/audio, GET /submissions/:id/video,
// GET /submissions/:id/inline-comments, POST /inline-comments/:id/resolve, GET /submissions/:id/audio-feedback, GET /submissions/:id/video-feedback,
// POST|GET /groups/:id/authorizations, POST /groups/:id/authorizations/respond, GET /authorizations/pending.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { apiFetch, uploadAssignmentFile } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { AutoTable } from "../ui61";
import { Section, Stat, Stats } from "../ui62";
import {
  MyAssignmentBar,
  RecordingUpload,
  mmss,
  useBump,
  useMyPick,
  type MyAssignment,
  type MyPick,
  type Recording,
} from "./asnShared";
import { A } from "./asnRoutes";

function NeedMine({
  pick,
  children,
}: {
  pick: MyPick;
  children: (a: MyAssignment) => React.ReactNode;
}) {
  if (!pick.current) return <Banner>Choose an assignment above to begin.</Banner>;
  return <>{children(pick.current)}</>;
}

const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/* ---------- draft copy ---------- */

type DraftFile = { id: string; name: string };

export function DraftPanel({ pick }: { pick: MyPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Your draft is kept on the server, not only on this device, so you can carry on from a phone
        or a lab computer. A draft is <strong>not</strong> a hand-in: your trainer cannot see it
        until you hand in from the assignment page.
      </Banner>
      <MyAssignmentBar pick={pick} only={(a) => !a.handedIn} />
      <NeedMine pick={pick}>{(a) => <DraftEditor key={a.id} a={a} />}</NeedMine>
    </div>
  );
}

function DraftEditor({ a }: { a: MyAssignment }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getAssignmentsDraftCopy(a.id), [n]);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [savedAt, setSavedAt] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [upErr, setUpErr] = useState("");
  const act = useAction(bump);
  const seen = useRef("");

  useEffect(() => {
    if (q.busy) return;
    const d = rec(q.data);
    const key = `${a.id}-${n}-${str(d.id)}-${num(d.revision)}`;
    if (seen.current === key) return;
    seen.current = key;
    setText(str(d.text));
    setFiles(asArr<unknown>(d.fileAssetIds).map((x, i) => ({ id: str(x), name: `File ${i + 1}` })));
    setRevision(q.data === null ? null : num(d.revision));
    setSavedAt(str(d.savedAt));
    setDirty(false);
  }, [q.data, q.busy, a.id, n]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const words = wordCount(text);
  const empty = !text.trim() && files.length === 0;
  const problem = empty
    ? "Write something or add a file."
    : text.length > 200000
      ? "The text is too long (the limit is 200,000 letters)."
      : files.length > 20
        ? "At most 20 files."
        : !a.allowText && text.trim()
          ? "This assignment does not take written answers."
          : !a.allowFiles && files.length
            ? "This assignment does not take files."
            : "";

  async function addFile(file: File | undefined) {
    if (!file) return;
    setUpErr("");
    setPct(0);
    try {
      const up = await uploadAssignmentFile(a.id, file, setPct);
      setFiles((f) => [...f, { id: up.id, name: up.name }]);
      setDirty(true);
    } catch (e) {
      setUpErr((e as Error).message || "The file could not be sent.");
    } finally {
      setPct(null);
    }
  }

  const openFile = useCallback(async (id: string) => {
    try {
      const r = await apiFetch<{ url: string }>(`/assignments/files/${id}/url`);
      window.open(r.url, "_blank", "noopener");
    } catch {
      setUpErr("That file could not be opened.");
    }
  }, []);

  const hasDraft = q.data !== null;
  return (
    <div className="space-y-4">
      <Stats>
        <Stat label="Words" value={words} />
        <Stat label="Files" value={files.length} />
        <Stat label="Last saved" value={savedAt ? stamp(savedAt) : "Not yet"} />
        <Stat
          label="Saved copy"
          value={dirty ? "Has unsaved changes" : "Up to date"}
          tone={dirty ? "warn" : "ok"}
        />
      </Stats>
      {q.err && <State tone="danger">{q.err}</State>}
      {!a.allowText && !a.allowFiles && (
        <State tone="warn">
          This assignment does not accept a written answer or files, so there is nothing to draft.
        </State>
      )}
      <FormCard
        title={`Draft for “${a.title}”`}
        submit={hasDraft ? "Save the draft" : "Start the draft"}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem || q.busy}
        onSubmit={() =>
          act.run(
            A.putAssignmentsDraftCopy(a.id),
            "PUT",
            {
              text: text.trim() ? text : null,
              fileAssetIds: files.map((f) => f.id),
              expectedRevision: revision,
            },
            "Draft saved.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        {a.allowText && (
          <Field
            label="Your answer"
            value={text}
            onChange={(v) => {
              setText(v);
              setDirty(true);
            }}
            area
            rows={14}
            hint="If someone else saved a newer draft (for example on another device), the save is refused. Reload and choose which text to keep."
          />
        )}
        {a.allowFiles && (
          <div className="space-y-2">
            <label className="block text-sm font-medium">
              Add a file to the draft
              <input
                type="file"
                className="mt-1 block min-h-[44px] w-full text-sm"
                disabled={pct !== null}
                onChange={(e) => void addFile(e.target.files?.[0])}
              />
            </label>
            {pct !== null && (
              <p role="status" className="text-xs text-ink/70">
                Sending… {pct}%
              </p>
            )}
            {upErr && (
              <p role="alert" className="text-sm text-red-700">
                {upErr}
              </p>
            )}
            {files.length > 0 && (
              <ul className="space-y-1 text-sm">
                {files.map((f) => (
                  <li
                    key={f.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>{f.name}</span>
                    <span className="flex gap-2">
                      <button
                        type="button"
                        className="min-h-[44px] underline"
                        onClick={() => void openFile(f.id)}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        className="min-h-[44px] underline"
                        onClick={() => {
                          setFiles(files.filter((x) => x.id !== f.id));
                          setDirty(true);
                        }}
                      >
                        Take out
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </FormCard>
      {hasDraft && (
        <Panel
          title="Throw this draft away"
          note="This removes the saved draft from the server. Your trainer never saw it, and you cannot get it back."
        >
          <TwoStep
            label="Discard the draft"
            sure="Yes, discard it"
            danger
            onYes={async () => {
              const ok = await act.run(
                A.deleteAssignmentsDraftCopy(a.id),
                "DELETE",
                undefined,
                "Draft discarded.",
              );
              if (ok) {
                seen.current = "";
                setText("");
                setFiles([]);
                setRevision(null);
                setDirty(false);
              }
            }}
          />
        </Panel>
      )}
    </div>
  );
}

/* ---------- late work ---------- */

export function LateWorkPanel({ pick }: { pick: MyPick }) {
  const [n, bump] = useBump();
  const mine = useGet<unknown>(A.getLateRequestsMine, [n]);
  const act = useAction(bump);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const rows = Array.isArray(mine.data)
    ? (mine.data as Rec[])
    : asArr<Rec>(mine.data, "items", "requests");
  const a = pick.current;
  const problem = !a
    ? "Choose the assignment."
    : a.handedIn
      ? "You have already handed this in."
      : reason.trim().length < 20
        ? "Explain what happened in a few sentences (at least 20 letters)."
        : reason.length > 1000
          ? "Keep the reason under 1000 letters."
          : evidence.length > 500
            ? "Keep the evidence note under 500 letters."
            : "";
  const titleOf = (id: string) => pick.rows.find((r) => r.id === id)?.title ?? "An assignment";
  return (
    <div className="space-y-4">
      <Banner>
        If you could not hand in on time, ask for the work to be accepted. Say what happened and
        mention any proof you can show your trainer (a doctor’s note, an outage notice). You can ask
        once for each assignment until it is decided.
      </Banner>
      <MyAssignmentBar pick={pick} only={(x) => !x.handedIn} />
      {a && (
        <FormCard
          title={`Ask to hand in “${a.title}” late`}
          submit="Send my request"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              A.postAssignmentsLateRequest(a.id),
              "POST",
              { reason: reason.trim(), evidenceNote: evidence.trim() || null },
              "Request sent. You will get a notification when it is decided.",
            );
            if (ok) {
              setReason("");
              setEvidence("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
          <Field
            label="What happened?"
            value={reason}
            onChange={setReason}
            area
            rows={5}
            max={1000}
          />
          <Field
            label="Proof you can show (optional)"
            value={evidence}
            onChange={setEvidence}
            max={500}
            hint="For example: “Clinic letter dated 12 March, available from student services”."
          />
        </FormCard>
      )}
      <Section title="My requests">
        <Loaded q={mine}>
          {() =>
            rows.length === 0 ? (
              <Empty>You have not asked for any late work to be accepted.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{titleOf(str(r.assignmentId))}</span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="mt-1 text-xs text-ink/60">
                      Asked {stamp(str(r.createdAt))} · {num(r.daysLate)} day(s) late · decided by{" "}
                      {str(r.tier) === "REGISTRAR" ? "the registrar" : "your trainer"}
                    </p>
                    <p className="mt-1">{clip(str(r.reason), 200)}</p>
                    {str(r.status) === "approved" && str(r.grantedUntil) && (
                      <State tone="ok">
                        Approved. You can hand in until {stamp(str(r.grantedUntil))}.
                      </State>
                    )}
                    {str(r.status) === "refused" && str(r.decisionNote) && (
                      <State tone="warn">Reason given: {str(r.decisionNote)}</State>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- take a hand-in back ---------- */

export function WithdrawPanel({ pick }: { pick: MyPick }) {
  const [n, bump] = useBump();
  const act = useAction(bump);
  const [reason, setReason] = useState("");
  const a = pick.current;
  const problem = !a
    ? "Choose the assignment."
    : !a.submissionId || !a.handedIn
      ? "You have not handed this in."
      : a.graded
        ? "This has already been marked, so it cannot be taken back."
        : reason.trim().length < 5
          ? "Say briefly why you are taking it back."
          : reason.length > 300
            ? "Keep the reason under 300 letters."
            : "";
  return (
    <div className="space-y-4" data-reload={n}>
      <Banner>
        Handed in the wrong file? You can take a hand-in back until it is marked. It becomes a draft
        again and you can hand in once more. If the deadline has passed, you may need to ask for
        late work to be accepted first.
      </Banner>
      <MyAssignmentBar pick={pick} only={(x) => x.handedIn && !x.graded} />
      {a && a.handedIn && !a.graded && (
        <FormCard
          title={`Take back “${a.title}”`}
          submit="Take it back"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          danger
          disabled={!!problem}
          onSubmit={async () => {
            if (
              !(await confirmAction(
                "Take this hand-in back? It will no longer count until you hand in again.",
              ))
            )
              return;
            const ok = await act.run(
              A.postSubmissionsWithdraw(a.submissionId),
              "POST",
              { reason: reason.trim() },
              "Taken back. It is a draft again.",
            );
            if (ok) setReason("");
          }}
        >
          {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
          <Field
            label="Why are you taking it back?"
            value={reason}
            onChange={setReason}
            area
            rows={3}
            max={300}
          />
        </FormCard>
      )}
      {a && !a.handedIn && (
        <State tone="neutral">
          “{a.title}” has not been handed in, so there is nothing to take back.
        </State>
      )}
    </div>
  );
}

/* ---------- spoken and filmed answers ---------- */

type Mode = "audio" | "video";

export function MediaAnswerPanel({ pick }: { pick: MyPick }) {
  const [n, bump] = useBump();
  const a = pick.current;
  const [mode, setMode] = useState<Mode>("audio");
  const [recording, setRecording] = useState<Recording | null>(null);
  const [transcript, setTranscript] = useState("");
  const act = useAction(bump);
  const audio = useGet<unknown>(a?.submissionId ? A.getSubmissionsAudio(a.submissionId) : null, [
    a?.submissionId,
    n,
  ]);
  const video = useGet<unknown>(a?.submissionId ? A.getSubmissionsVideo(a.submissionId) : null, [
    a?.submissionId,
    n,
  ]);
  const aRows = Array.isArray(audio.data) ? (audio.data as Rec[]) : asArr<Rec>(audio.data, "items");
  const vRows = Array.isArray(video.data) ? (video.data as Rec[]) : asArr<Rec>(video.data, "items");
  const problem = !a
    ? "Choose the assignment."
    : !recording
      ? `Choose your ${mode} file.`
      : recording.seconds < 1
        ? "Type how long it is."
        : transcript.length > 20000
          ? "The written version is too long."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Some tasks ask you to explain or show something aloud. Add a recording to your answer. A
        written version (a transcript) helps your marker and anyone who cannot play the file, so
        please add one if you can.
      </Banner>
      <MyAssignmentBar pick={pick} />
      {a && (
        <FormCard
          title={`Add a recording to “${a.title}”`}
          submit="Add the recording"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            if (!recording || !a) return;
            const path =
              mode === "audio" ? A.postAssignmentsAudio(a.id) : A.postAssignmentsVideo(a.id);
            const ok = await act.run(
              path,
              "POST",
              {
                mediaAssetId: recording.assetId,
                durationSeconds: recording.seconds,
                transcript: transcript.trim() || null,
              },
              "Recording added to your answer.",
            );
            if (ok) {
              setRecording(null);
              setTranscript("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
          <div role="radiogroup" aria-label="Kind of recording" className="flex gap-3">
            {(["audio", "video"] as Mode[]).map((m) => (
              <label key={m} className="flex min-h-[44px] items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="media-mode"
                  checked={mode === m}
                  onChange={() => {
                    setMode(m);
                    setRecording(null);
                  }}
                />
                {m === "audio" ? "Spoken (audio)" : "Filmed (video)"}
              </label>
            ))}
          </div>
          <RecordingUpload
            kind={mode}
            courseId={a.courseId}
            value={recording}
            onChange={setRecording}
            label={mode === "audio" ? "Audio file" : "Video file"}
          />
          <Field
            label="Written version of what you say (optional)"
            value={transcript}
            onChange={setTranscript}
            area
            rows={5}
            max={20000}
          />
        </FormCard>
      )}
      {a?.submissionId ? (
        <Section title="Recordings already on this answer">
          <Tally
            items={[
              { k: "Audio", v: aRows.length },
              { k: "Video", v: vRows.length },
            ]}
          />
          <AutoTable
            caption="Audio"
            rows={aRows.map((r) => ({
              Length: mmss(r.durationSeconds),
              Transcript: str(r.transcript) ? "Yes" : "No",
              Added: stamp(str(r.createdAt)),
            }))}
            empty="No audio yet."
          />
          <AutoTable
            caption="Video"
            rows={vRows.map((r) => ({
              Length: mmss(r.durationSeconds),
              Transcript: str(r.transcript) ? "Yes" : "No",
              Added: stamp(str(r.createdAt)),
            }))}
            empty="No video yet."
          />
        </Section>
      ) : (
        a && (
          <State tone="neutral">
            Recordings you have already added show here once you have a hand-in or a saved attempt
            for this assignment.
          </State>
        )
      )}
    </div>
  );
}

/* ---------- feedback ---------- */

export function MyFeedbackPanel({ pick }: { pick: MyPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Comments your marker attached to exact words in your answer, and any recorded feedback. Tick
        a comment off when you have acted on it so you can see what is left.
      </Banner>
      <MyAssignmentBar pick={pick} only={(x) => !!x.submissionId} />
      <NeedMine pick={pick}>
        {(a) =>
          a.submissionId ? (
            <FeedbackView key={a.submissionId} a={a} />
          ) : (
            <Empty>You have no hand-in for this assignment.</Empty>
          )
        }
      </NeedMine>
    </div>
  );
}

function FeedbackView({ a }: { a: MyAssignment }) {
  const [n, bump] = useBump();
  const comments = useGet<unknown>(A.getSubmissionsInlineComments(a.submissionId), [n]);
  const audio = useGet<unknown>(A.getSubmissionsAudioFeedback(a.submissionId), [n]);
  const video = useGet<unknown>(A.getSubmissionsVideoFeedback(a.submissionId), [n]);
  const detail = useGet<unknown>(`/assignments/${a.id}/mine`, [a.id]);
  const act = useAction(bump);
  const text = str(rec(detail.data).textAnswer ?? rec(detail.data).text);
  const rows = Array.isArray(comments.data)
    ? (comments.data as Rec[])
    : asArr<Rec>(comments.data, "items", "comments");
  const aRows = Array.isArray(audio.data) ? (audio.data as Rec[]) : asArr<Rec>(audio.data, "items");
  const vRows = Array.isArray(video.data) ? (video.data as Rec[]) : asArr<Rec>(video.data, "items");
  const left = rows.filter((r) => !bool(r.resolved)).length;
  return (
    <div className="space-y-4">
      <Stats>
        <Stat label="Comments" value={rows.length} />
        <Stat label="Still to deal with" value={left} tone={left ? "warn" : "ok"} />
        <Stat label="Audio feedback" value={aRows.length} />
        <Stat label="Video feedback" value={vRows.length} />
      </Stats>
      <Section title="Comments on your answer">
        <Loaded q={comments}>
          {() =>
            rows.length === 0 ? (
              <Empty>No comments on your answer yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((c) => {
                  const done = bool(c.resolved);
                  return (
                    <li key={str(c.id)} className="rounded border border-line bg-white p-3 text-sm">
                      {text && (
                        <p className="text-xs italic text-ink/60">
                          On: “{clip(text.slice(num(c.start), num(c.end)), 160)}”
                        </p>
                      )}
                      <p className="mt-1">{str(c.comment)}</p>
                      <label className="mt-2 flex min-h-[44px] items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={done}
                          disabled={act.busy}
                          onChange={(e) =>
                            void act.run(A.postInlineCommentsResolve(str(c.id)), "POST", {
                              resolved: e.target.checked,
                            })
                          }
                        />
                        I have dealt with this
                      </label>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <Section title="Recorded feedback">
        <AutoTable
          caption="Audio feedback"
          rows={aRows.map((r) => ({
            Length: mmss(r.durationSeconds),
            Note: str(r.note),
            Sent: stamp(str(r.createdAt)),
          }))}
          empty="No audio feedback."
        />
        <AutoTable
          caption="Video feedback"
          rows={vRows.map((r) => ({
            Length: mmss(r.durationSeconds),
            Note: str(r.note),
            Sent: stamp(str(r.createdAt)),
          }))}
          empty="No video feedback."
        />
      </Section>
    </div>
  );
}

/* ---------- group sign-off ---------- */

type GroupInfo = {
  id: string;
  name: string;
  assignmentId: string;
  assignmentTitle: string;
  members: { userId: string; fullName: string }[];
  mine: boolean;
};

function useMyGroups(rows: MyAssignment[], reloadKey: number) {
  const group = useMemo(() => rows.filter((r) => r.mode === "GROUP"), [rows]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (group.length === 0) {
      setGroups([]);
      return;
    }
    let live = true;
    setBusy(true);
    Promise.all(
      group.map((g) =>
        apiFetch<unknown>(`/assignments/${g.id}/groups`)
          .then((d) =>
            asArr<Rec>(d).map(
              (x): GroupInfo => ({
                id: str(x.id),
                name: str(x.name, "Group"),
                assignmentId: g.id,
                assignmentTitle: g.title,
                mine: bool(x.mine),
                members: asArr<Rec>(x.members).map((m) => ({
                  userId: str(m.userId),
                  fullName: str(m.fullName),
                })),
              }),
            ),
          )
          .catch(() => [] as GroupInfo[]),
      ),
    )
      .then((all) => live && setGroups(all.flat()))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [group, reloadKey]);
  return { groups, busy, hasGroupWork: group.length > 0 };
}

export function GroupSignoffPanel() {
  const [n, bump] = useBump();
  const pick = useMyPick("a64-group-pick", n);
  const g = useMyGroups(pick.rows, n);
  const pending = useGet<unknown>(A.getAuthorizationsPending, [n]);
  const act = useAction(bump);
  const mine = g.groups.filter((x) => x.mine);
  const pendingRows = Array.isArray(pending.data)
    ? (pending.data as Rec[])
    : asArr<Rec>(pending.data, "items", "requests");
  const nameFor = (userId: string) => {
    for (const grp of g.groups) {
      const m = grp.members.find((x) => x.userId === userId);
      if (m) return m.fullName;
    }
    return "A group member";
  };
  const groupOf = (id: string) => g.groups.find((x) => x.id === id);
  return (
    <div className="space-y-4">
      <Banner>
        In a group assignment one person hands in for everyone. Before they can, each other member
        must agree that the work is the group’s and ready. Ask your group below, or answer a request
        from someone else.
      </Banner>
      {!g.busy && !g.hasGroupWork && (
        <State tone="neutral">None of your assignments are group assignments.</State>
      )}
      <Section title={`Requests waiting for my answer (${pendingRows.length})`}>
        <Loaded q={pending}>
          {() =>
            pendingRows.length === 0 ? (
              <Empty>No one is waiting for you to sign off.</Empty>
            ) : (
              <ul className="space-y-2">
                {pendingRows.map((r) => {
                  const gid = str(r.groupId);
                  const sub = str(r.submitterUserId);
                  const info = groupOf(gid);
                  return (
                    <li
                      key={`${gid}-${sub}`}
                      className="rounded border border-line bg-white p-3 text-sm"
                    >
                      <p>
                        <strong>{nameFor(sub)}</strong> wants to hand in{" "}
                        {info ? `“${info.assignmentTitle}”` : "the group’s work"} for{" "}
                        {info?.name ?? "your group"}.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              A.postGroupsAuthorizationsRespond(gid),
                              "POST",
                              { submitterUserId: sub, authorize: true },
                              "You agreed.",
                            )
                          }
                        >
                          Yes, hand it in
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              A.postGroupsAuthorizationsRespond(gid),
                              "POST",
                              { submitterUserId: sub, authorize: false },
                              "You said no. They have been told.",
                            )
                          }
                        >
                          Not yet
                        </Go>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          }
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
      </Section>
      <Section title="Asking my group to agree">
        {g.busy ? (
          <p className="text-sm text-ink/60">Loading your groups…</p>
        ) : mine.length === 0 ? (
          <Empty>You are not in a group yet. Join one from the assignment page.</Empty>
        ) : (
          mine.map((grp) => <AskGroup key={grp.id} grp={grp} onChanged={bump} />)
        )}
      </Section>
    </div>
  );
}

function AskGroup({ grp, onChanged }: { grp: GroupInfo; onChanged: () => void }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getGroupsAuthorizations(grp.id), [n]);
  const act = useAction(() => {
    bump();
    onChanged();
  });
  const s = rec(q.data);
  const needed = num(s.needed);
  const authorized = asArr<unknown>(s.authorized).length || num(s.authorizedCount);
  const declined = asArr<unknown>(s.declined).length || num(s.declinedCount);
  const ready = needed === 0 || (needed > 0 && authorized >= needed);
  return (
    <Panel
      title={`${grp.name} — ${grp.assignmentTitle}`}
      note={`Members: ${grp.members.map((m) => m.fullName).join(", ") || "none listed"}`}
    >
      <Loaded q={q}>
        {() => (
          <div className="space-y-2">
            <Tally
              items={[
                { k: "Others who must agree", v: needed },
                { k: "Agreed", v: authorized, tone: "ok" },
                { k: "Said not yet", v: declined, tone: declined ? "warn" : "neutral" },
              ]}
            />
            {ready ? (
              <State tone="ok">
                Your group has agreed. You can hand in from the assignment page.
              </State>
            ) : (
              <State tone="warn">
                {str(s.blocked ?? s.message) ||
                  "You cannot hand in for the group until the others have agreed."}
              </State>
            )}
            <Go
              busy={act.busy}
              onClick={() =>
                void act.run(
                  A.postGroupsAuthorizations(grp.id),
                  "POST",
                  undefined,
                  "Your group has been asked.",
                )
              }
            >
              {needed > 0 ? "Ask them again" : "Ask my group to agree"}
            </Go>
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
          </div>
        )}
      </Loaded>
    </Panel>
  );
}
