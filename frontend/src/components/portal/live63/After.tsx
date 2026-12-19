// A63 LIVE — before and after a class: captions and transcripts, who may keep the recording, how people took part, and classes that repeat.
// Real routes (under /registry-live43): POST /sessions/:id/captions, GET /sessions/:id/captions/feed, POST /sessions/:id/transcript/import, POST /sessions/:id/transcript/attach,
// PUT /sessions/:id/recording-expiry, PUT /sessions/:id/recording-download, GET /sessions/:id/recording-downloads, POST /recording-expiry/sweep,
// GET /sessions/:id/participation/table, GET /sessions/:id/bandwidth/struggling, GET /courses/:id/repeat-late, GET /courses/:id/feedback,
// POST /sessions/:id/series, POST /sessions/:id/series/materialise, POST /sessions/:id/series/skip, POST /sessions/:id/series/end, GET /calendar/sessions/:id/ics.
import { useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import {
  Banner,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  toLocalInput,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, RowGrid, Select } from "../ui60";
import { AutoTable, Choose1, FactList, TextFile, iso, useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { L } from "./liveRoutes";

/* ---------- words on screen ---------- */

type Line = { from: string; to: string; text: string };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function CaptionsPanel({ id }: { id: string }) {
  const [lines, setLines] = useState<Line[]>([{ from: "0", to: "4", text: "" }]);
  const act = useAction();
  const vtt = useAction();
  const [text, setText] = useState("");
  const attach = useAction();
  const [after, setAfter] = useState("0");
  const feed = useResult<unknown>();
  const used = lines.filter((l) => l.text.trim());
  const bad = used.find(
    (l) =>
      real(l.from) === null ||
      real(l.to) === null ||
      real(l.from)! < 0 ||
      real(l.to)! <= real(l.from)!,
  );
  const problem =
    used.length === 0
      ? "Write at least one line."
      : bad
        ? `Line “${bad.text.slice(0, 20)}” must end after it starts.`
        : used.some((l) => l.text.length > 200)
          ? "A caption line holds at most 200 letters."
          : "";
  const rows = asArr<Rec>(rec(feed.data).lines ?? rec(feed.data).captions ?? feed.data);
  return (
    <div className="space-y-4">
      <Banner>
        Captions let deaf learners and people in noisy places follow. Add them while the class runs,
        or import a finished file afterwards.
      </Banner>
      <FormCard
        title="Add caption lines"
        note="Times are in seconds from the start of the class."
        submit="Send the lines"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              L.pushCaptions(id),
              "POST",
              {
                lines: used.map((l) => ({
                  startMs: Math.round(real(l.from)! * 1000),
                  endMs: Math.round(real(l.to)! * 1000),
                  text: l.text.trim(),
                })),
              },
              "Captions sent.",
            )
          ) {
            setLines([
              {
                from: String(real(used[used.length - 1].to) ?? 0),
                to: String((real(used[used.length - 1].to) ?? 0) + 4),
                text: "",
              },
            ]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Send is off because: {problem}</p>}
        <RowGrid
          label="Lines"
          rows={lines as unknown as Record<string, string>[]}
          onChange={(v) => setLines(v as unknown as Line[])}
          columns={[
            { key: "from", head: "From (s)", type: "number", placeholder: "0" },
            { key: "to", head: "To (s)", type: "number", placeholder: "4" },
            { key: "text", head: "What is said", placeholder: "Welcome to today's class" },
          ]}
          blank={{ from: "", to: "", text: "" }}
          addLabel="Add a line"
          max={200}
        />
      </FormCard>
      <Section
        title="Import captions from a file"
        note="A WebVTT (.vtt) file from your recording tool or a transcription service."
      >
        <TextFile label="Choose the file" accept=".vtt,.txt" onText={(t) => setText(t)} />
        <Field label="Or paste it" value={text} onChange={setText} area rows={6} max={2_000_000} />
        {text.trim().length < 10 && (
          <p className="text-xs text-ink/60">
            The button is off until at least 10 letters are loaded.
          </p>
        )}
        <Go
          busy={vtt.busy}
          disabled={text.trim().length < 10}
          onClick={() =>
            void vtt.run(L.importVtt(id), "POST", { vtt: text }, "Transcript imported.")
          }
        >
          Import it
        </Go>
        {vtt.err && (
          <p role="alert" className="text-sm text-red-700">
            {vtt.err}
          </p>
        )}
        {vtt.msg && (
          <p role="status" className="text-sm text-green-800">
            {vtt.msg}
          </p>
        )}
      </Section>
      <Section
        title="Put the transcript with the recording"
        note="Learners who watch the recording later see the words beside it, and can search them."
      >
        <Go
          busy={attach.busy}
          onClick={() =>
            void attach.run(L.attach(id), "POST", undefined, "Attached to the recording.")
          }
        >
          Attach it
        </Go>
        {attach.err && (
          <p role="alert" className="text-sm text-red-700">
            {attach.err}
          </p>
        )}
        {attach.msg && (
          <p role="status" className="text-sm text-green-800">
            {attach.msg}
          </p>
        )}
      </Section>
      <Section title="See what viewers see now">
        <NumBox label="Lines after second" value={after} onChange={setAfter} min={0} />
        <Go
          busy={feed.busy}
          onClick={() => void feed.run(`${L.captionFeed(id)}?after=${whole(after) ?? 0}`)}
        >
          Show the captions
        </Go>
        {feed.err && (
          <p role="alert" className="text-sm text-red-700">
            {feed.err}
          </p>
        )}
        {feed.data !== null && (
          <ul className="space-y-1 text-sm">
            {rows.length === 0 && <li className="text-ink/60">No captions yet.</li>}
            {rows.map((r, i) => (
              <li key={str(r.id) || i} className="flex gap-2 border border-line bg-white px-2 py-1">
                <span className="shrink-0 tabular-nums text-ink/60">
                  {mmss(num(r.startMs) / 1000)}
                </span>
                <span>{str(r.text)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/* ---------- keeping the recording ---------- */

export function RecordingPanel({ id }: { id: string }) {
  const [n, setN] = useState(0);
  const log = useGet<unknown>(L.downloads(id), [id, n]);
  const [days, setDays] = useState("");
  const [forever, setForever] = useState(false);
  const [who, setWho] = useState("staff");
  const [mark, setMark] = useState(true);
  const exp = useAction();
  const dl = useAction();
  const sweep = useAction();
  const d = whole(days);
  const expProblem = forever
    ? ""
    : d === null || d < 1 || d > 3650
      ? "Keep it for 1 to 3650 days, or choose to keep it forever."
      : "";
  const rows = asArr<Rec>(rec(log.data).downloads ?? log.data);
  return (
    <div className="space-y-4">
      <Banner>
        Recordings show people's faces and voices. Keep them only as long as they help, and decide
        who may download a copy.
      </Banner>
      <FormCard
        title="How long to keep the recording"
        submit="Save"
        busy={exp.busy}
        msg={exp.msg}
        err={exp.err}
        disabled={!!expProblem}
        onSubmit={async () => {
          await exp.run(
            L.expiry(id),
            "PUT",
            { days: forever ? null : d },
            forever ? "It will be kept until you change this." : "Saved.",
          );
        }}
      >
        {expProblem && <p className="text-xs text-ink/60">Save is off because: {expProblem}</p>}
        <Check label="Keep it forever" checked={forever} onChange={setForever} />
        {!forever && (
          <NumBox
            label="Delete it after"
            value={days}
            onChange={setDays}
            min={1}
            max={3650}
            suffix="days"
          />
        )}
      </FormCard>
      <FormCard
        title="Who may download a copy"
        submit="Save"
        busy={dl.busy}
        msg={dl.msg}
        err={dl.err}
        onSubmit={async () => {
          if (
            await dl.run(L.downloadPolicy(id), "PUT", { download: who, watermark: mark }, "Saved.")
          )
            setN((x) => x + 1);
        }}
      >
        <Select
          label="Downloading is allowed for"
          value={who}
          onChange={setWho}
          options={[
            { id: "all", label: "Everyone in the class" },
            { id: "staff", label: "Staff only" },
            { id: "none", label: "Nobody (watch online only)" },
          ]}
        />
        <Check label="Put the downloader's name on every copy" checked={mark} onChange={setMark} />
      </FormCard>
      <Section title="Who has downloaded it">
        <Loaded q={log}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nobody has downloaded it."
              title={(r) => str(r.userName ?? r.userId)}
              meta={(r) => [
                { k: "When", v: str(r.createdAt ?? r.at) ? when(str(r.createdAt ?? r.at)) : "" },
                { k: "Role", v: words(str(r.role)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Delete recordings that have passed their time"
        note="For administrators. Runs across all classes. Deleted recordings cannot be brought back."
      >
        <TwoStep
          label="Delete them now"
          sure="Yes, delete expired recordings"
          onYes={() => void sweep.run(L.sweep, "POST", undefined, "Done.")}
        />
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.msg && (
          <p role="status" className="text-sm text-green-800">
            {sweep.msg}
          </p>
        )}
      </Section>
    </div>
  );
}

/* ---------- how people took part ---------- */

export function ParticipationPanel({ id }: { id: string }) {
  const table = useGet<unknown>(L.table(id), [id]);
  const weak = useGet<unknown>(L.struggling(id), [id]);
  const rows = asArr<Rec>(rec(table.data).rows ?? rec(table.data).participants ?? table.data);
  const slow = asArr<Rec>(rec(weak.data).students ?? rec(weak.data).struggling ?? weak.data);
  return (
    <div className="space-y-4">
      <Section title="Who took part">
        <Loaded q={table}>
          {() =>
            rows.length ? (
              <AutoTable rows={rows} caption="Participation" max={40} />
            ) : (
              <p className="text-sm text-ink/60">No participation recorded for this class.</p>
            )
          }
        </Loaded>
      </Section>
      <Section
        title="Who struggled with the connection"
        note="Learners whose connection was too slow for video. Reach out, and share the recording and captions."
      >
        <Loaded q={weak}>
          {() => (
            <ItemList
              rows={slow}
              empty="Nobody had trouble."
              title={(r) => str(r.userName ?? r.name ?? r.userId)}
              meta={(r) => [
                {
                  k: "Speed",
                  v: r.downKbps !== undefined ? `${Math.round(num(r.downKbps))} kbps` : "",
                },
                { k: "Delay", v: r.rttMs ? `${Math.round(num(r.rttMs))} ms` : "" },
                { k: "Lost data", v: r.packetLossPct ? `${num(r.packetLossPct)}%` : "" },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- across a course ---------- */

export function CoursePanel() {
  const courses = useCourseList();
  const [courseId, setCourseId] = useState("");
  const [min, setMin] = useState("3");
  const late = useGet<unknown>(
    courseId ? `${L.repeatLate(courseId)}?min=${whole(min) ?? 3}` : null,
    [courseId, min],
  );
  const fb = useGet<unknown>(courseId ? L.feedback(courseId) : null, [courseId]);
  const lateRows = asArr<Rec>(rec(late.data).students ?? rec(late.data).late ?? late.data);
  const f = rec(fb.data);
  const comments = asArr<Rec>(f.comments ?? f.responses);
  return (
    <div className="space-y-4">
      <Choose1
        label="Course"
        value={courseId}
        onChange={setCourseId}
        options={courses.options}
        none="Choose a course…"
      />
      {courseId && (
        <>
          <Section
            title="Learners who keep joining late"
            note="Coming late again and again often means a problem with transport, work or data, not laziness."
          >
            <NumBox
              label="Late at least"
              value={min}
              onChange={setMin}
              min={2}
              max={30}
              suffix="times"
            />
            <Loaded q={late}>
              {() =>
                lateRows.length ? (
                  <AutoTable rows={lateRows} caption="Repeat late joiners" max={20} />
                ) : (
                  <p className="text-sm text-ink/60">Nobody is regularly late.</p>
                )
              }
            </Loaded>
          </Section>
          <Section title="What learners said about the live classes">
            <Loaded q={fb}>
              {() => (
                <div className="space-y-2">
                  <Stats>
                    <Stat label="Replies" value={num(f.count ?? comments.length)} />
                    <Stat
                      label="Average (1 to 5)"
                      value={
                        f.average !== undefined ? String(Math.round(num(f.average) * 10) / 10) : "—"
                      }
                    />
                  </Stats>
                  {comments.length > 0 && (
                    <ItemList
                      rows={comments}
                      title={(c) => `${num(c.score ?? c.rating)} out of 5`}
                      body={(c) => <p>{str(c.comment ?? c.text)}</p>}
                      meta={(c) => [{ k: "Class", v: str(c.sessionTitle) }]}
                    />
                  )}
                  <FactList data={f} skip={["count", "average", "comments", "responses"]} />
                </div>
              )}
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

/* ---------- classes that repeat ---------- */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SeriesPanel({ id }: { id: string }) {
  const [freq, setFreq] = useState("weekly");
  const [every, setEvery] = useState("1");
  const [days, setDays] = useState<number[]>([]);
  const [end, setEnd] = useState("count");
  const [count, setCount] = useState("10");
  const [until, setUntil] = useState(toLocalInput(new Date(Date.now() + 90 * 86_400_000)));
  const [skips, setSkips] = useState("");
  const [skipDay, setSkipDay] = useState("");
  const act = useAction();
  const m = useAction();
  const sk = useAction();
  const e = whole(every);
  const c = whole(count);
  const problem =
    e === null || e < 1 || e > 12
      ? "Repeat every 1 to 12."
      : end === "count" && (c === null || c < 1 || c > 150)
        ? "Number of classes is 1 to 150."
        : end === "until" && new Date(until).getTime() < Date.now()
          ? "The end date is in the past."
          : freq === "weekly" && days.length === 0
            ? "Choose at least one day of the week."
            : "";
  const skipList = skips.split(/[\s,]+/).filter(Boolean);
  const badSkip = skipList.find((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x));
  return (
    <div className="space-y-4">
      <FormCard
        title="Repeat this class"
        note="Creates the pattern. Then press “Create the classes” to put them in everyone's calendar."
        submit="Save the pattern"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem || !!badSkip}
        onSubmit={async () => {
          const body: Rec = { freq, intervalN: e, exceptions: skipList };
          if (freq === "weekly") body.byDay = days;
          if (end === "count") body.countN = c;
          else body.untilAt = iso(until);
          await act.run(L.series(id), "POST", body, "Pattern saved.");
        }}
      >
        {(problem || badSkip) && (
          <p className="text-xs text-ink/60">
            Save is off because: {problem || `“${badSkip}” is not a date written like 2026-03-31.`}
          </p>
        )}
        <Select
          label="Repeats"
          value={freq}
          onChange={setFreq}
          options={[
            { id: "daily", label: "Every day" },
            { id: "weekly", label: "Every week" },
            { id: "monthly", label: "Every month" },
          ]}
        />
        <NumBox
          label="Every"
          value={every}
          onChange={setEvery}
          min={1}
          max={12}
          suffix={freq === "daily" ? "day(s)" : freq === "weekly" ? "week(s)" : "month(s)"}
        />
        {freq === "weekly" && (
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">On these days</legend>
            <div className="flex flex-wrap gap-3">
              {DAYS.map((d, i) => (
                <Check
                  key={d}
                  label={d}
                  checked={days.includes(i)}
                  onChange={() =>
                    setDays((a) => (a.includes(i) ? a.filter((x) => x !== i) : [...a, i].sort()))
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
        <Segmented
          name="It ends"
          value={end}
          onChange={setEnd}
          options={[
            { id: "count", label: "After a number of classes" },
            { id: "until", label: "On a date" },
          ]}
        />
        {end === "count" ? (
          <NumBox label="Number of classes" value={count} onChange={setCount} min={1} max={150} />
        ) : (
          <label className="block text-sm font-medium">
            Last day
            <input
              type="datetime-local"
              className="input mt-1 block"
              min={toLocalInput(new Date())}
              value={until}
              onChange={(ev) => setUntil(ev.target.value)}
            />
          </label>
        )}
        <Field
          label="Dates with no class (optional)"
          value={skips}
          onChange={setSkips}
          max={400}
          hint="Written like 2026-04-03, separated by commas."
        />
      </FormCard>
      <Section title="Put the classes in the calendar">
        <div className="flex flex-wrap gap-2">
          <Go
            busy={m.busy}
            onClick={() =>
              void m.run(L.materialise(id), "POST", undefined, "The classes were created.")
            }
          >
            Create the classes
          </Go>
          <TwoStep
            danger
            label="End the series"
            sure="Yes, stop repeating"
            onYes={() => void m.run(L.endSeries(id), "POST", undefined, "The series was ended.")}
          />
        </div>
        {m.err && (
          <p role="alert" className="text-sm text-red-700">
            {m.err}
          </p>
        )}
        {m.msg && (
          <p role="status" className="text-sm text-green-800">
            {m.msg}
          </p>
        )}
      </Section>
      <Section
        title="Skip one date"
        note="For a public holiday or a clash. The class on that date is cancelled and people are told."
      >
        <label className="block text-sm font-medium">
          The date
          <input
            type="date"
            className="input mt-1 block"
            value={skipDay}
            onChange={(ev) => setSkipDay(ev.target.value)}
          />
        </label>
        <Go
          busy={sk.busy}
          disabled={!skipDay}
          onClick={() => void sk.run(L.skip(id), "POST", { day: skipDay }, "That date is skipped.")}
        >
          Skip it
        </Go>
        {!skipDay && <span className="ml-2 text-xs text-ink/60">Pick a date first.</span>}
        {sk.err && (
          <p role="alert" className="text-sm text-red-700">
            {sk.err}
          </p>
        )}
        {sk.msg && (
          <p role="status" className="text-sm text-green-800">
            {sk.msg}
          </p>
        )}
      </Section>
    </div>
  );
}

/* ---------- my calendar ---------- */

export function CalendarPanel({ id }: { id: string }) {
  const [err, setErr] = useState("");
  return (
    <Section
      title="Add this class to my calendar"
      note="Downloads a file that opens in Google Calendar, Outlook and phone calendars."
    >
      <Go
        onClick={() =>
          void downloadFrom(L.ics(id), "live-class.ics").catch((e) => setErr((e as Error).message))
        }
      >
        Download the calendar file
      </Go>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </Section>
  );
}
