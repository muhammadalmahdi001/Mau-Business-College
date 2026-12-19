import { useCallback, useEffect, useState } from "react";
import { PortalSection, Badge } from "./Primitives";
import { apiFetch } from "../../lib/api";

// A24 (LIVE026, LIVE027, CAL009, SUP032) — student booking and trainer diary for office-hour consultations.
type Open = { slotId: string; startsAt: string };
type Mine = {
  id: string;
  startsAt: string;
  topic: string;
  status: string;
  trainerName: string;
  link: string | null;
};
type Diary = {
  id: string;
  startsAt: string;
  topic: string;
  status: string;
  student: { fullName: string; cardId: string | null } | null;
};
const fmt = (iso: string) =>
  new Date(iso).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const tone = (s: string) =>
  (s === "booked" ? "warn" : s === "completed" ? "ok" : "neutral") as "ok" | "warn" | "neutral";

export function StudentBooking({ trainerId }: { trainerId: string }) {
  const [open, setOpen] = useState<Open[] | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [pick, setPick] = useState("");
  const [topic, setTopic] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<Mine[]>("/office-hours/mine")
      .then(setMine)
      .catch(() => setMine([]));
    if (!trainerId) {
      setOpen(null);
      return;
    }
    apiFetch<Open[]>(`/office-hours/availability/${trainerId}`)
      .then(setOpen)
      .catch((e) => {
        setOpen([]);
        setErr(e instanceof Error ? e.message : "Could not load times.");
      });
  }, [trainerId]);
  useEffect(() => {
    setErr(null);
    load();
  }, [load]);

  async function book() {
    setErr(null);
    setMsg(null);
    const [slotId, startsAt] = pick.split("|");
    try {
      await apiFetch("/office-hours/book", {
        method: "POST",
        body: JSON.stringify({ slotId, startsAt, topic }),
      });
      setMsg("Booked. Your trainer has been told.");
      setPick("");
      setTopic("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not book.");
      load();
    }
  }
  async function cancel(id: string) {
    setErr(null);
    try {
      await apiFetch(`/office-hours/${id}/cancel`, { method: "POST" });
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not cancel.");
    }
  }

  return (
    <PortalSection title="Book a 20-minute consultation">
      {!trainerId && (
        <p className="text-sm text-ink/50">Choose a trainer above to see open times.</p>
      )}
      {trainerId && open && open.length === 0 && (
        <p className="text-sm text-ink/50">No open times in the next two weeks.</p>
      )}
      {trainerId && open && open.length > 0 && (
        <div className="space-y-2">
          <select
            className="input"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            aria-label="Time"
          >
            <option value="">Choose a time…</option>
            {open.map((o) => (
              <option key={o.startsAt} value={`${o.slotId}|${o.startsAt}`}>
                {fmt(o.startsAt)}
              </option>
            ))}
          </select>
          <input
            aria-label="What do you want to discuss?"
            className="input"
            placeholder="What do you want to discuss?"
            value={topic}
            maxLength={300}
            onChange={(e) => setTopic(e.target.value)}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={!pick || !topic.trim()}
            onClick={book}
          >
            Book
          </button>
        </div>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-forest">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="mt-2 text-sm text-navy-dark">
          {err}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
          {mine.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                {fmt(b.startsAt)} · {b.trainerName} · {b.topic}
                {b.link && /^https?:\/\//i.test(b.link) && (
                  <>
                    {" "}
                    ·{" "}
                    <a
                      href={b.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-navy underline"
                    >
                      Join
                    </a>
                  </>
                )}
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={tone(b.status)}>{b.status.replace("_", " ")}</Badge>
                {b.status === "booked" && new Date(b.startsAt) > new Date() && (
                  <button type="button" className="text-xs underline" onClick={() => cancel(b.id)}>
                    Cancel
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </PortalSection>
  );
}

export function TrainerDiary() {
  const [rows, setRows] = useState<Diary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    apiFetch<Diary[]>("/office-hours/trainer")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  async function act(id: string, path: string, body?: object) {
    setErr(null);
    try {
      await apiFetch(`/office-hours/${id}/${path}`, {
        method: path === "outcome" ? "PATCH" : "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    }
  }
  return (
    <PortalSection title="Booked consultations">
      {rows && rows.length === 0 && (
        <p className="text-sm text-ink/50">No student has booked a consultation yet.</p>
      )}
      <ul className="divide-y divide-line text-sm">
        {rows?.map((b) => {
          const started = new Date(b.startsAt) <= new Date();
          return (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {fmt(b.startsAt)} · {b.student?.fullName ?? "Student"} · {b.topic}
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={tone(b.status)}>{b.status.replace("_", " ")}</Badge>
                {b.status === "booked" && !started && (
                  <button
                    type="button"
                    className="text-xs underline"
                    onClick={() => act(b.id, "cancel")}
                  >
                    Cancel
                  </button>
                )}
                {b.status === "booked" && started && (
                  <>
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={() => act(b.id, "outcome", { status: "completed" })}
                    >
                      Held
                    </button>
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={() => act(b.id, "outcome", { status: "no_show" })}
                    >
                      No-show
                    </button>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {err && (
        <p role="alert" className="mt-2 text-xs text-navy-dark">
          {err}
        </p>
      )}
    </PortalSection>
  );
}
