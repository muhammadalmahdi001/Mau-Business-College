// A64 MOB — learning without a signal: save a course to this device, record progress while offline, send it later, settle sync clashes, and see when saved lessons expire.
// Real routes (under /registry-mob43): GET /offline/courses/:id/manifest, POST /offline/courses/:id/confirm, GET /offline/lessons/:id, GET /offline/devices,
// DELETE /offline/devices/:id, POST /offline/progress, GET /offline/progress/pending, POST /sync, GET /sync/changes, GET /sync/conflicts, POST /sync/conflicts/:id/resolve.
// (under /registry-mob44): GET /offline/expiry-policy, GET /courses/:id/offline/expiry, GET /courses/:id/offline/may-open, GET /offline/expiring,
// GET /courses/:id/offline/assessments, GET /assessments/:id/offline-check, POST /assessments/:id/offline-sync-check.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter, TwoStep } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { stamp } from "../ui56";
import { M43 } from "./mob43Routes";
import { M44 } from "./mob44Routes";
import {
  CoursePicker,
  deviceId,
  listFrom,
  queueProgress,
  readOutbox,
  sizeText,
  useOutbox,
} from "./mobShared";

type Saved = { id: string; etag: string; bytes: number; title: string };

const cacheName = (courseId: string) => `a64-offline-${courseId}`;

async function savedLessons(courseId: string): Promise<string[]> {
  if (!("caches" in window)) return [];
  const c = await caches.open(cacheName(courseId));
  return (await c.keys()).map((r) => decodeURIComponent(r.url.split("/").pop() ?? ""));
}

export function DownloadsPanel() {
  const [courseId, setCourseId] = useState("");
  const manifest = useGet<unknown>(courseId ? M43.getOfflineCoursesManifest(courseId) : null, [
    courseId,
  ]);
  const [onDevice, setOnDevice] = useState<string[]>([]);
  const [step, setStep] = useState({ done: 0, total: 0, note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const supported = "caches" in window;
  const items = listFrom(manifest.data, "items", "lessons", "files");
  const totalBytes = items.reduce((s, i) => s + num(i.bytes), 0);

  const refresh = useCallback(() => {
    if (courseId)
      void savedLessons(courseId)
        .then(setOnDevice)
        .catch(() => setOnDevice([]));
  }, [courseId]);
  useEffect(refresh, [refresh]);

  async function download() {
    setBusy(true);
    setErr("");
    setOk("");
    const stored: Saved[] = [];
    try {
      const cache = await caches.open(cacheName(courseId));
      setStep({ done: 0, total: items.length, note: "Starting…" });
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const id = str(it.id);
        const body = await apiFetch<unknown>(M43.getOfflineLessons(id));
        await cache.put(
          `/offline/${encodeURIComponent(id)}`,
          new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }),
        );
        stored.push({ id, etag: str(it.etag, "none"), bytes: num(it.bytes), title: str(it.title) });
        setStep({ done: i + 1, total: items.length, note: str(it.title, `Item ${i + 1}`) });
      }
      await apiFetch(M43.postOfflineCoursesConfirm(courseId), {
        method: "POST",
        body: JSON.stringify({
          deviceId: deviceId(),
          items: stored.map((s) => ({ id: s.id, etag: s.etag, bytes: s.bytes })),
        }),
      });
      setOk(`${stored.length} item${stored.length === 1 ? "" : "s"} saved on this device.`);
      refresh();
    } catch (e) {
      setErr((e as Error).message || "The download stopped. Nothing was confirmed to the server.");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    await caches.delete(cacheName(courseId));
    setOnDevice([]);
    setOk("Removed from this device.");
  }

  return (
    <div className="space-y-4">
      <Banner>
        Save a course to this device and read it without a signal. The server keeps a list of what
        each of your devices holds, so downloads can be switched off if a device is lost.
      </Banner>
      {!supported && <State tone="warn">This browser cannot store lessons for offline use.</State>}
      <CoursePicker value={courseId} onChange={setCourseId} />
      {courseId && (
        <Loaded q={manifest}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Items in the course" value={items.length} />
                <Stat label="Download size" value={sizeText(totalBytes)} />
                <Stat
                  label="Already on this device"
                  value={onDevice.length}
                  tone={onDevice.length ? "ok" : "neutral"}
                />
              </Stats>
              {busy && (
                <Meter
                  value={step.done}
                  max={Math.max(1, step.total)}
                  label={`${step.done} of ${step.total}: ${step.note}`}
                />
              )}
              <div className="flex flex-wrap gap-2">
                <Go
                  busy={busy}
                  disabled={!supported || items.length === 0}
                  onClick={() => void download()}
                >
                  {onDevice.length ? "Update the saved copy" : "Save to this device"}
                </Go>
                {onDevice.length > 0 && (
                  <TwoStep
                    label="Remove from this device"
                    sure="Yes, remove"
                    danger
                    onYes={() => void clear()}
                  />
                )}
              </div>
              {err && <State tone="danger">{err}</State>}
              {ok && (
                <p role="status" className="text-sm text-green-800">
                  {ok}
                </p>
              )}
              <AutoTable
                caption="What would be saved"
                rows={items.map((i) => ({
                  Item: str(i.title ?? i.id),
                  Kind: str(i.kind),
                  Size: sizeText(num(i.bytes)),
                  "On device": onDevice.includes(str(i.id)) ? "Yes" : "No",
                }))}
              />
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function MyDevicesPanel() {
  const q = useGet<unknown>(M43.getOfflineDevices);
  const act = useAction(q.reload);
  const rows = listFrom(q.data, "items", "devices");
  const here = deviceId();
  return (
    <div className="space-y-4">
      <Banner>
        Every phone, tablet or browser that has saved your courses. If you no longer use one, remove
        it so it stops counting.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No device has saved a course yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((d) => {
                const id = str(d.deviceId ?? d.id);
                return (
                  <li
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">
                        {str(d.label ?? d.name ?? d.platform, "Device")}
                      </span>
                      {id === here && (
                        <span className="ml-2 rounded bg-sand px-1.5 py-0.5 text-xs">
                          This browser
                        </span>
                      )}
                      <span className="block text-xs text-ink/60">
                        {num(d.items ?? d.itemCount)} items · last seen{" "}
                        {stamp(str(d.lastSeenAt ?? d.updatedAt))}
                      </span>
                    </span>
                    <TwoStep
                      label="Forget this device"
                      sure="Yes, forget it"
                      danger
                      onYes={() =>
                        void act.run(
                          M43.deleteOfflineDevices(str(d.id ?? d.deviceId)),
                          "DELETE",
                          undefined,
                          "Device forgotten.",
                        )
                      }
                    />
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
    </div>
  );
}

export function OutboxPanel() {
  const box = useOutbox();
  const pending = useGet<unknown>(M43.getOfflineProgressPending);
  const send = useResult<Rec>();
  const [lesson, setLesson] = useState("");
  const [courseId, setCourseId] = useState("");
  const [kind, setKind] = useState<"lesson_complete" | "lesson_progress">("lesson_progress");
  const [percent, setPercent] = useState("50");
  const outline = useGet<unknown>(courseId ? M43.getCoursesTree(courseId) : null, [courseId]);
  const lessons = listFrom(rec(outline.data).modules ?? outline.data, "modules").flatMap((m) =>
    asArr<Rec>(m.lessons),
  );
  const pct = Number(percent);
  const rows = listFrom(pending.data, "items", "events", "pending");
  return (
    <div className="space-y-4">
      <Banner>
        When you study without a signal, the progress is written down here on this device. When you
        are back online, send it. Each note has its own number, so sending twice never counts a
        lesson twice.
      </Banner>
      <Panel title="Note progress while offline">
        <CoursePicker value={courseId} onChange={setCourseId} />
        <Choose1
          label="Lesson"
          value={lesson}
          onChange={setLesson}
          options={lessons.map((l) => ({ id: str(l.id), label: str(l.title) }))}
          none="Choose a lesson…"
          wide
        />
        <Segmented
          name="progress-kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "lesson_progress", label: "Part way through" },
            { id: "lesson_complete", label: "Finished it" },
          ]}
        />
        {kind === "lesson_progress" && (
          <label className="block text-sm font-medium">
            How far? ({percent}%)
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              className="mt-1 block w-full"
            />
          </label>
        )}
        <Go
          disabled={
            !lesson ||
            (kind === "lesson_progress" && (!Number.isFinite(pct) || pct < 0 || pct > 100))
          }
          onClick={() => {
            queueProgress(lesson, kind, kind === "lesson_progress" ? pct : undefined);
            box.refresh();
          }}
        >
          Write it down
        </Go>
        {!lesson && <p className="text-xs text-ink/60">Choose a course and lesson first.</p>}
      </Panel>
      <Section title={`Waiting on this device (${box.events.length})`}>
        {box.events.length === 0 ? (
          <Empty>Nothing is waiting to be sent.</Empty>
        ) : (
          <div className="space-y-2">
            <AutoTable
              caption="Not sent yet"
              rows={box.events.map((e) => ({
                Lesson: e.lessonId.slice(0, 8),
                What: e.kind === "lesson_complete" ? "Finished" : `${e.percent ?? 0}%`,
                Noted: stamp(e.at),
              }))}
            />
            <div className="flex flex-wrap gap-2">
              <Go
                busy={send.busy}
                onClick={async () => {
                  const events = readOutbox();
                  const r = await send.run(M43.postOfflineProgress, "POST", {
                    deviceId: deviceId(),
                    events,
                  });
                  if (r) {
                    box.save([]);
                    pending.reload();
                  }
                }}
              >
                Send it now
              </Go>
              <TwoStep
                label="Throw these away"
                sure="Yes, discard"
                danger
                onYes={() => box.save([])}
              />
            </div>
          </div>
        )}
        {send.err && <State tone="danger">{send.err}</State>}
        {send.data && <ResultView data={send.data} caption="What the server did" />}
      </Section>
      <Section
        title="Progress the server is holding"
        note="Events the server received but has not applied yet."
      >
        <Loaded q={pending}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing is held.</Empty>
            ) : (
              <AutoTable caption="Held on the server" rows={rows} />
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function SyncPanel() {
  const [cursor, setCursor] = useState("");
  const changes = useGet<unknown>(
    `${M43.getSyncChanges}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    [cursor],
  );
  const conflicts = useGet<unknown>(M43.getSyncConflicts);
  const act = useAction(() => {
    conflicts.reload();
    changes.reload();
  });
  const push = useResult<Rec>();
  const c = listFrom(conflicts.data, "items", "conflicts");
  const ch = rec(changes.data);
  const chRows = listFrom(ch.conflicts ?? ch.changes ?? changes.data, "conflicts", "changes");
  return (
    <div className="space-y-4">
      <Banner>
        A clash happens when something was changed on two devices before they met, for example a
        draft edited on your phone and your laptop. Choose which version wins. Nothing is lost
        silently.
      </Banner>
      <Section title={`Clashes waiting for you (${c.length})`}>
        <Loaded q={conflicts}>
          {() =>
            c.length === 0 ? (
              <Empty>No clashes. Everything agrees.</Empty>
            ) : (
              <ul className="space-y-3">
                {c.map((x) => {
                  const id = str(x.id ?? x.opId);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <p className="font-medium">
                        {str(x.kind, "Change")} · {str(x.entityId).slice(0, 10)}
                      </p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div className="rounded bg-sand p-2">
                          <p className="text-xs font-medium">Mine</p>
                          <pre className="whitespace-pre-wrap text-xs">
                            {JSON.stringify(x.mine ?? x.payload ?? {}, null, 1).slice(0, 400)}
                          </pre>
                        </div>
                        <div className="rounded bg-sand p-2">
                          <p className="text-xs font-medium">On the server</p>
                          <pre className="whitespace-pre-wrap text-xs">
                            {JSON.stringify(x.server ?? x.serverValue ?? {}, null, 1).slice(0, 400)}
                          </pre>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              M43.postSyncConflictsResolve(id),
                              "POST",
                              { keep: "mine" },
                              "Kept your version.",
                            )
                          }
                        >
                          Keep mine
                        </Go>
                        <Go
                          quiet
                          busy={act.busy}
                          onClick={() =>
                            void act.run(
                              M43.postSyncConflictsResolve(id),
                              "POST",
                              { keep: "server" },
                              "Kept the server’s version.",
                            )
                          }
                        >
                          Keep the server’s
                        </Go>
                      </div>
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
      <Section
        title="Changes since"
        note="Shows clashes recorded after the time you pick. Leave it empty for the last week."
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium">
            From
            <input
              type="datetime-local"
              className="mt-1 block min-h-[44px] rounded border border-line px-2"
              onChange={(e) =>
                setCursor(e.target.value ? new Date(e.target.value).toISOString() : "")
              }
            />
          </label>
        </div>
        <Loaded q={changes}>
          {() => (
            <AutoTable
              caption="Recorded changes"
              rows={chRows}
              empty="No changes in this period."
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Check in with the server"
        note="Sends an empty sync so the server can tell this device is current."
      >
        <Go
          quiet
          busy={push.busy}
          onClick={() => void push.run(M43.postSync, "POST", { deviceId: deviceId(), ops: [] })}
        >
          Sync now
        </Go>
        {push.err && <State tone="danger">{push.err}</State>}
        {push.data && <ResultView data={push.data} caption="Sync result" />}
      </Section>
    </div>
  );
}

export function ExpiryPanel() {
  const policy = useGet<unknown>(M44.getOfflineExpiryPolicy);
  const soon = useGet<unknown>(`${M44.getOfflineExpiring}?hours=72`);
  const [courseId, setCourseId] = useState("");
  const [kind, setKind] = useState("lesson");
  const status = useGet<unknown>(
    courseId
      ? `${M44.getCoursesOfflineExpiry(courseId)}?deviceId=${encodeURIComponent(deviceId())}`
      : null,
    [courseId],
  );
  const may = useGet<unknown>(
    courseId
      ? `${M44.getCoursesOfflineMayOpen(courseId)}?deviceId=${encodeURIComponent(deviceId())}&kind=${kind}&online=${navigator.onLine ? 1 : 0}`
      : null,
    [courseId, kind],
  );
  const rows = listFrom(soon.data, "items", "expiring");
  const m = rec(may.data);
  return (
    <div className="space-y-4">
      <Banner>
        Saved lessons do not last forever, so a lost device cannot keep your course for ever. Here
        is how long each kind lasts and what is about to run out.
      </Banner>
      <Section title="How long things last">
        <Loaded q={policy}>
          {() => <ResultView data={policy.data} caption="Offline rules" />}
        </Loaded>
      </Section>
      <Section title="Running out in the next 3 days">
        <Loaded q={soon}>
          {() => (
            <AutoTable caption="Expiring soon" rows={rows} empty="Nothing is about to expire." />
          )}
        </Loaded>
      </Section>
      <Section title="Check one course on this device">
        <CoursePicker value={courseId} onChange={setCourseId} />
        {courseId && (
          <>
            <Select
              label="What do you want to open?"
              value={kind}
              onChange={setKind}
              options={[
                { id: "lesson", label: "A lesson" },
                { id: "assessment", label: "An assessment" },
              ]}
            />
            <Loaded q={status}>
              {() => <ResultView data={status.data} caption="Saved copy on this device" />}
            </Loaded>
            <Loaded q={may}>
              {() => (
                <State tone={m.allowed === false || m.mayOpen === false ? "warn" : "ok"}>
                  {str(m.message ?? m.reason) ||
                    (m.allowed === false || m.mayOpen === false
                      ? "This cannot be opened offline now."
                      : "You can open this offline.")}
                </State>
              )}
            </Loaded>
          </>
        )}
      </Section>
    </div>
  );
}

export function OfflineAssessmentsPanel() {
  const [courseId, setCourseId] = useState("");
  const [aid, setAid] = useState("");
  const list = useGet<unknown>(courseId ? M44.getCoursesOfflineAssessments(courseId) : null, [
    courseId,
  ]);
  const check = useGet<unknown>(aid ? M44.getAssessmentsOfflineCheck(aid) : null, [aid]);
  const judge = useResult<Rec>();
  const [started, setStarted] = useState("");
  const [finished, setFinished] = useState("");
  const [attempts, setAttempts] = useState("1");
  const rows = listFrom(list.data, "items", "assessments");
  const n = Number(attempts);
  const problem = !aid
    ? "Choose the assessment."
    : !started || !finished
      ? "Give the start and finish times."
      : new Date(finished) <= new Date(started)
        ? "It must finish after it started."
        : !Number.isInteger(n) || n < 0 || n > 50
          ? "Attempts used is a whole number from 0 to 50."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Some assessments may be done offline, some may not. See the rule for each, and after you
        finish one offline, ask the server whether your attempt can be accepted when you reconnect.
      </Banner>
      <CoursePicker
        value={courseId}
        onChange={(v) => {
          setCourseId(v);
          setAid("");
        }}
      />
      {courseId && (
        <Loaded q={list}>
          {() => (
            <Choose1
              label="Assessment"
              value={aid}
              onChange={setAid}
              options={rows.map((r) => ({
                id: str(r.id),
                label: `${str(r.title)}${bool(r.offlineAllowed ?? r.allowed) ? "" : " (online only)"}`,
              }))}
              none="Choose an assessment…"
              wide
            />
          )}
        </Loaded>
      )}
      {aid && (
        <Loaded q={check}>
          {() => <ResultView data={check.data} caption="Offline rule for this assessment" />}
        </Loaded>
      )}
      {aid && (
        <FormCard
          title="Ask whether my offline attempt counts"
          submit="Ask the server"
          busy={judge.busy}
          err={judge.err}
          disabled={!!problem}
          onSubmit={() =>
            judge.run(M44.postAssessmentsOfflineSyncCheck(aid), "POST", {
              startedAt: new Date(started).toISOString(),
              finishedAt: new Date(finished).toISOString(),
              attemptsUsed: n,
            })
          }
        >
          {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
          <label className="block text-sm font-medium">
            When you started
            <input
              type="datetime-local"
              value={started}
              onChange={(e) => setStarted(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
          <label className="block text-sm font-medium">
            When you finished
            <input
              type="datetime-local"
              value={finished}
              onChange={(e) => setFinished(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
          <label className="block text-sm font-medium">
            Attempts used so far
            <input
              inputMode="numeric"
              value={attempts}
              onChange={(e) => setAttempts(e.target.value.replace(/[^0-9]/g, ""))}
              className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
            />
          </label>
        </FormCard>
      )}
      {judge.data && (
        <Tally
          items={[
            {
              k: "Verdict",
              v: bool(rec(judge.data).accepted ?? rec(judge.data).ok) ? "Accepted" : "Not accepted",
              tone: bool(rec(judge.data).accepted ?? rec(judge.data).ok) ? "ok" : "warn",
            },
          ]}
        />
      )}
      {judge.data && <ResultView data={judge.data} caption="Details" />}
    </div>
  );
}
