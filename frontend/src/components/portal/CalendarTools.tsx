// A40 CAL007/014/017/018/019/021 — the learner's calendar tools: filter by source / course / type with the source named on every entry, a warning when three or more deadlines fall inside 48 hours, add your own study session with an optional reminder, and book a revision session. Everything is saved through /registry-cal40.
import { FormEvent, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../lib/api";
import { formatDateTime } from "../../lib/formatDateTime";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
type Item = {
  id: string;
  kind: string;
  title: string;
  courseTitle: string | null;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  source: { label: string; source: string };
};
type Agenda = {
  total: number;
  shown: number;
  options: { kinds: string[]; sources: string[]; courses: string[] };
  items: Item[];
};
type Conflicts = {
  clusters: {
    from: string;
    to: string;
    count: number;
    items: { id: string; title: string; at: string }[];
  }[];
};
const inputCls = "rounded-sm border border-line px-2 py-1 text-sm";
export default function CalendarTools() {
  const [agenda, setAgenda] = useState<Agenda | null>(null),
    [conf, setConf] = useState<Conflicts | null>(null),
    [err, setErr] = useState<string | null>(null),
    [kind, setKind] = useState(""),
    [source, setSource] = useState(""),
    [course, setCourse] = useState("");
  const [title, setTitle] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [remind, setRemind] = useState(""),
    [mode, setMode] = useState<"study" | "revision">("study"),
    [msg, setMsg] = useState<string | null>(null);
  useUnsavedChanges(!!(title || start || end));
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (kind) p.set("kinds", kind);
    if (source) p.set("sources", source);
    if (course) p.set("course", course);
    return p.toString();
  }, [kind, source, course]);
  const load = () => {
    apiFetch<Agenda>(`/registry-cal40/agenda?${query}`)
      .then(setAgenda)
      .catch((e) => setErr(e instanceof Error ? e.message : "Could not load the calendar."));
  };
  useEffect(load, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    apiFetch<Conflicts>("/registry-cal40/deadline-conflicts")
      .then(setConf)
      .catch(() => undefined);
  }, []);
  async function add(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const body = {
        title,
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
        ...(mode === "study" && remind ? { reminderMinutes: Number(remind) } : {}),
      };
      await apiFetch(mode === "study" ? "/registry-cal40/study" : "/registry-cal40/revision/mine", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMsg(mode === "study" ? "Study session added." : "Revision session booked.");
      setTitle("");
      setStart("");
      setEnd("");
      setRemind("");
      load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not save.");
    }
  }
  return (
    <section aria-labelledby="cal-tools" className="space-y-4 rounded-sm border border-line p-4">
      <h2 id="cal-tools" className="font-display text-lg">
        Your calendar tools
      </h2>
      {conf && conf.clusters.length > 0 && (
        <div
          role="alert"
          className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <strong>Busy stretch ahead.</strong>
          {conf.clusters.map((c) => (
            <p key={c.from} className="mt-1">
              {c.count} deadlines between {formatDateTime(c.from)} and {formatDateTime(c.to)}:{" "}
              {c.items.map((i) => i.title).join(", ")}.
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the calendar">
        <label className="text-xs">
          Type
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className={`${inputCls} ml-1`}
          >
            <option value="">All</option>
            {agenda?.options.kinds.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="text-xs">
          Source
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className={`${inputCls} ml-1`}
          >
            <option value="">All</option>
            {agenda?.options.sources.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="text-xs">
          Course
          <select
            value={course}
            onChange={(e) => setCourse(e.target.value)}
            className={`${inputCls} ml-1`}
          >
            <option value="">All</option>
            {agenda?.options.courses.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <span className="self-center text-xs text-ink/50" aria-live="polite">
          {agenda ? `Showing ${agenda.shown} of ${agenda.total}` : ""}
        </span>
      </div>
      <ul className="divide-y divide-line text-sm">
        {agenda?.items.slice(0, 40).map((i) => (
          <li key={i.id} className="flex justify-between gap-3 py-1.5">
            <span>
              <span className="font-medium">{i.title}</span>
              <span className="block text-xs text-ink/50">
                {i.allDay ? "All day" : formatDateTime(i.startsAt)}
                {i.courseTitle ? ` · ${i.courseTitle}` : ""}
              </span>
            </span>
            <span
              className="self-center rounded-sm border border-line px-1.5 text-xs"
              title={`Source: ${i.source.source}`}
            >
              {i.source.label}
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
        <label className="text-xs">
          Add
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "study" | "revision")}
            className={`${inputCls} ml-1`}
          >
            <option value="study">Study session</option>
            <option value="revision">Revision session</option>
          </select>
        </label>
        <label className="text-xs">
          Title
          <input
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={`${inputCls} ml-1`}
          />
        </label>
        <label className="text-xs">
          From
          <input
            required
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={`${inputCls} ml-1`}
          />
        </label>
        <label className="text-xs">
          To
          <input
            required
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={`${inputCls} ml-1`}
          />
        </label>
        {mode === "study" && (
          <label className="text-xs">
            Remind me
            <select
              value={remind}
              onChange={(e) => setRemind(e.target.value)}
              className={`${inputCls} ml-1`}
            >
              <option value="">No reminder</option>
              {[5, 10, 15, 30, 60, 120, 1440].map((m) => (
                <option key={m} value={m}>
                  {m >= 60 ? `${m / 60} h before` : `${m} min before`}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper">Save</button>
      </form>
      {msg && (
        <p role="status" className="text-sm text-green-800">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </section>
  );
}
