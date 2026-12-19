// A64 MOB — getting files and answers off a weak connection safely: resumable uploads, photo evidence with a tamper check, and quiz recovery.
// Real routes (under /registry-mob43): POST /uploads, PUT /uploads/:id/chunks/:index, POST /uploads/:id/complete, GET /uploads, GET /uploads/:id/resume,
// POST /uploads/:id/extend, DELETE /uploads/:id, POST|GET /evidence, GET /evidence/:id/verify,
// GET /quizzes/:id/recover, PUT /quizzes/:id/autosave, DELETE /quizzes/:id/autosave.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Check, Meter, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { Choose1 } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { M43 } from "./mob43Routes";
import {
  CoursePicker,
  deviceId,
  listFrom,
  sendInPieces,
  sizeText,
  type UploadProgress,
} from "./mobShared";
import { getToken } from "../../../lib/token-store";

function ProgressLine({ p }: { p: UploadProgress | null }) {
  if (!p) return null;
  return <Meter value={p.sent} max={Math.max(1, p.total)} label={p.note} />;
}

export function UploadsPanel() {
  const list = useGet<unknown>(M43.getUploads);
  const act = useAction(list.reload);
  const [file, setFile] = useState<File | null>(null);
  const [purpose, setPurpose] = useState("lesson");
  const [prog, setProg] = useState<UploadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Rec | null>(null);
  const [resumeFor, setResumeFor] = useState("");
  const [advice, setAdvice] = useState<Rec | null>(null);
  const rows = listFrom(list.data, "items", "uploads");

  async function go(resumeId?: string) {
    if (!file) return;
    setBusy(true);
    setErr("");
    setDone(null);
    try {
      const r = await sendInPieces(file, purpose, setProg, resumeId);
      setDone(r);
      setFile(null);
      setResumeFor("");
      list.reload();
    } catch (e) {
      setErr(
        `${(e as Error).message || "The upload stopped."} It is saved as an unfinished upload below, so you can carry on later.`,
      );
      list.reload();
    } finally {
      setBusy(false);
      setProg(null);
    }
  }

  const resume = useResult<Rec>();
  return (
    <div className="space-y-4">
      <Banner>
        Big files are sent in small parts. If your signal drops, nothing is lost: carry on from the
        unfinished list and only the missing parts are sent again. The file is checked at the end to
        make sure it arrived whole.
      </Banner>
      <Panel title="Send a file">
        <label className="block text-sm font-medium">
          File
          <input
            type="file"
            disabled={busy}
            className="mt-1 block min-h-[44px] w-full text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        {file && (
          <p className="text-xs text-ink/70">
            {file.name} · {sizeText(file.size)}
          </p>
        )}
        <Choose1
          label="What is it for?"
          value={purpose}
          onChange={setPurpose}
          options={[
            { id: "lesson", label: "A lesson or course file" },
            { id: "assignment", label: "An assignment" },
            { id: "evidence", label: "Evidence" },
            { id: "other", label: "Something else" },
          ]}
        />
        <Go busy={busy} disabled={!file} onClick={() => void go(resumeFor || undefined)}>
          {resumeFor ? "Carry on this upload" : "Start the upload"}
        </Go>
        {!file && <p className="text-xs text-ink/60">Choose a file first.</p>}
        <ProgressLine p={prog} />
        {err && <State tone="warn">{err}</State>}
        {done && (
          <State tone="ok">
            Finished: {str(done.fileName, "your file")} ({sizeText(num(done.bytes))}). Reference{" "}
            {str(done.uploadId).slice(0, 8)}.
          </State>
        )}
      </Panel>
      <Section
        title={`Unfinished uploads (${rows.length})`}
        note="To carry one on, press its button, then choose the same file again above."
      >
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No unfinished uploads.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((u) => {
                  const id = str(u.uploadId ?? u.id);
                  const missing = asArr<unknown>(u.missing ?? u.missingChunks).length;
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(u.fileName, "File")}</span>
                        <StatusPill status={bool(u.expired) ? "expired" : "open"} />
                      </div>
                      <p className="text-xs text-ink/60">
                        {missing ? `${missing} parts still to send` : "Ready to finish"}
                        {str(u.expiresAt) && ` · expires ${stamp(str(u.expiresAt))}`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          quiet
                          onClick={async () => {
                            setResumeFor(id);
                            const r = await resume.run(`${M43.getUploadsResume(id)}?attempts=0`);
                            setAdvice(r);
                          }}
                        >
                          Carry on this one
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              M43.postUploadsExtend(id),
                              "POST",
                              undefined,
                              "Given another 24 hours.",
                            )
                          }
                        >
                          Give it 24 more hours
                        </Go>
                        <TwoStep
                          label="Cancel it"
                          sure="Yes, cancel"
                          danger
                          onYes={() =>
                            void act.run(
                              M43.deleteUploads(id),
                              "DELETE",
                              undefined,
                              "Upload cancelled.",
                            )
                          }
                        />
                      </div>
                      {resumeFor === id && advice && (
                        <ResultView
                          data={advice}
                          caption="What the server says"
                          skip={["uploadId"]}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
        {act.err && <State tone="danger">{act.err}</State>}
        {act.msg && (
          <p role="status" className="text-sm text-green-800">
            {act.msg}
          </p>
        )}
      </Section>
    </div>
  );
}

export function EvidencePanel() {
  const list = useGet<unknown>(M43.getEvidence);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [useGps, setUseGps] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [aid, setAid] = useState("");
  const asg = useGet<unknown>(courseId ? `/assignments/course/${courseId}` : null, [courseId]);
  const [prog, setProg] = useState<UploadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const verify = useResult<Rec>();
  const [verifyFor, setVerifyFor] = useState("");
  const rows = listFrom(list.data, "items", "evidence");

  async function position(): Promise<{ latitude: number; longitude: number } | null> {
    if (!useGps || !navigator.geolocation) return null;
    return new Promise((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => resolve(null),
        { timeout: 8000 },
      ),
    );
  }

  async function submit() {
    if (!file) return;
    setBusy(true);
    setErr("");
    setOk("");
    try {
      const up = await sendInPieces(file, "evidence", setProg);
      const assetId = str(up.assetId ?? up.id ?? up.uploadId);
      const gps = await position();
      const capturedAt = new Date(file.lastModified || Date.now()).toISOString();
      const res = await fetch("/api" + M43.postEvidence, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken() ?? ""}`,
        },
        body: JSON.stringify({
          assetId,
          ...(aid ? { assignmentId: aid } : {}),
          capturedAt,
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          deviceNote: (note.trim() || `Browser ${deviceId().slice(0, 12)}`).slice(0, 200),
        }),
      });
      if (!res.ok)
        throw new Error(
          str(rec(await res.json().catch(() => ({}))).message) ||
            "The photo could not be registered.",
        );
      setOk("Photo saved as evidence with a fingerprint, so any later change can be detected.");
      setFile(null);
      setNote("");
      list.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      setProg(null);
    }
  }

  return (
    <div className="space-y-4">
      <Banner>
        Take a photo of practical work, a workshop result or a document. It is stamped with the time
        it was taken and a digital fingerprint, so your trainer can be sure it was not changed
        later. Location is only added if you tick the box.
      </Banner>
      <Panel title="Add a photo">
        <label className="block text-sm font-medium">
          Take or choose a photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            className="mt-1 block min-h-[44px] w-full text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <Field label="What does it show? (optional)" value={note} onChange={setNote} max={200} />
        <CoursePicker
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setAid("");
          }}
          label="Is it for an assignment? (optional)"
        />
        {courseId && (
          <Choose1
            label="Assignment"
            value={aid}
            onChange={setAid}
            none="Not for a specific assignment"
            options={asArr<Rec>(asg.data).map((a) => ({ id: str(a.id), label: str(a.title) }))}
            wide
          />
        )}
        <Check
          label="Add my location to this photo"
          checked={useGps}
          onChange={setUseGps}
          hint="Your browser will ask first. Skip this unless the place matters."
        />
        <Go busy={busy} disabled={!file} onClick={() => void submit()}>
          Save the photo
        </Go>
        {!file && <p className="text-xs text-ink/60">Choose a photo first.</p>}
        <ProgressLine p={prog} />
        {err && <State tone="danger">{err}</State>}
        {ok && <State tone="ok">{ok}</State>}
      </Panel>
      <Section title={`My evidence photos (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No evidence photos yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => {
                  const id = str(r.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">{str(r.deviceNote, "Photo")}</p>
                      <p className="text-xs text-ink/60">
                        Taken {stamp(str(r.capturedAt))}
                        {r.latitude != null ? " · with location" : ""}
                      </p>
                      <Go
                        quiet
                        busy={verify.busy && verifyFor === id}
                        onClick={async () => {
                          setVerifyFor(id);
                          await verify.run(M43.getEvidenceVerify(id));
                        }}
                      >
                        Check it has not been changed
                      </Go>
                      {verifyFor === id && verify.data && (
                        <State
                          tone={
                            bool(rec(verify.data).intact ?? rec(verify.data).ok) ? "ok" : "danger"
                          }
                        >
                          {bool(rec(verify.data).intact ?? rec(verify.data).ok)
                            ? "The photo matches its fingerprint. It has not been changed."
                            : "The photo does NOT match its fingerprint. Tell your trainer."}
                        </State>
                      )}
                      {verifyFor === id && verify.err && <State tone="danger">{verify.err}</State>}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function QuizRecoveryPanel() {
  const [courseId, setCourseId] = useState("");
  const [quizId, setQuizId] = useState("");
  const quizzes = useGet<unknown>(courseId ? M43.getCoursesQuizzes(courseId) : null, [courseId]);
  const [n, setN] = useState(0);
  const saved = useGet<unknown>(quizId ? M43.getQuizzesRecover(quizId) : null, [quizId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [index, setIndex] = useState("0");
  const [mins, setMins] = useState("");
  const s = rec(saved.data);
  const has =
    bool(s.found ?? s.exists) ||
    (!!s.answers && Object.keys(rec(s.answers)).length > 0) ||
    num(s.currentIndex) > 0;
  const idx = Number(index);
  const m = mins === "" ? null : Number(mins);
  const problem = !quizId
    ? "Choose the quiz."
    : !Number.isInteger(idx) || idx < 0 || idx > 1000
      ? "Question number must be a whole number up to 1000."
      : m !== null && (!Number.isFinite(m) || m < 0 || m > 1440)
        ? "Minutes left must be between 0 and 1440."
        : "";
  const answers = rec(s.answers);
  return (
    <div className="space-y-4">
      <Banner>
        If your phone died or the signal dropped mid-quiz, your answers and the time left were
        saved. See what was kept here, and throw it away if you want a clean start.
      </Banner>
      <CoursePicker
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setQuizId("");
        }}
      />
      {courseId && (
        <Loaded q={quizzes}>
          {() => (
            <Choose1
              label="Quiz"
              value={quizId}
              onChange={setQuizId}
              options={listFrom(quizzes.data, "items", "quizzes").map((q) => ({
                id: str(q.id),
                label: str(q.title),
              }))}
              none="Choose a quiz…"
              wide
            />
          )}
        </Loaded>
      )}
      {quizId && (
        <Loaded q={saved}>
          {() => (
            <div className="space-y-3">
              {has ? (
                <>
                  <Stats>
                    <Stat label="Questions answered" value={Object.keys(answers).length} />
                    <Stat label="You were on question" value={num(s.currentIndex) + 1} />
                    <Stat
                      label="Time left"
                      value={
                        s.remainingSeconds === undefined
                          ? "—"
                          : `${Math.floor(num(s.remainingSeconds) / 60)} min`
                      }
                    />
                    <Stat label="Saved" value={str(s.savedAt) ? stamp(str(s.savedAt)) : "—"} />
                  </Stats>
                  <TwoStep
                    label="Discard the saved attempt"
                    sure="Yes, discard it"
                    danger
                    onYes={() =>
                      void act.run(
                        M43.deleteQuizzesAutosave(quizId),
                        "DELETE",
                        undefined,
                        "Saved attempt discarded.",
                      )
                    }
                  />
                </>
              ) : (
                <Empty>Nothing was saved for this quiz.</Empty>
              )}
              <FormCard
                title="Save my place"
                submit="Save my place"
                busy={act.busy}
                msg={act.msg}
                err={act.err}
                disabled={!!problem}
                onSubmit={() =>
                  act.run(
                    M43.putQuizzesAutosave(quizId),
                    "PUT",
                    {
                      deviceId: deviceId(),
                      answers,
                      currentIndex: idx,
                      ...(m === null ? {} : { remainingSeconds: Math.round(m * 60) }),
                      savedAt: new Date().toISOString(),
                    },
                    "Your place is saved.",
                  )
                }
              >
                {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
                <Field
                  label="Question number I am on (starting at 0)"
                  value={index}
                  onChange={(v) => setIndex(v.replace(/[^0-9]/g, ""))}
                />
                <Field
                  label="Minutes left (optional)"
                  value={mins}
                  onChange={(v) => setMins(v.replace(/[^0-9]/g, ""))}
                />
              </FormCard>
            </div>
          )}
        </Loaded>
      )}
      <Tally items={[{ k: "This device", v: deviceId().slice(0, 12) }]} />
    </div>
  );
}
