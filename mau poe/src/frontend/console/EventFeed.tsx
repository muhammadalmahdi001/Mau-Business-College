import { useEffect, useRef, useState } from "react";
import { loadSession } from "./session";
interface Ev {
  seq: number;
  type: string;
  at?: string;
  data?: Record<string, unknown>;
}
/** Live feed of events the signed-in person is allowed to see. Uses polling of the events endpoint (works through any proxy) and resumes from the last sequence number after a drop. */
export function EventFeed() {
  const [events, setEvents] = useState<Ev[]>([]);
  const [state, setState] = useState<"live" | "retrying">("live");
  const last = useRef(0);
  useEffect(() => {
    let alive = true;
    let timer: any;
    const tick = async () => {
      try {
        const s = loadSession();
        const r = await fetch(`/api/poe/events?since=${last.current}`, {
          headers: s ? { Authorization: `Bearer ${s.token}` } : {},
        });
        if (!r.ok) throw new Error(String(r.status));
        const b = await r.json();
        if (!alive) return;
        const fresh: Ev[] = (b.events ?? []).filter((e: Ev) => e.seq > last.current);
        if (fresh.length) {
          last.current = Math.max(...fresh.map((e) => e.seq));
          setEvents((p) => [...fresh.reverse(), ...p].slice(0, 100));
        }
        setState("live");
      } catch {
        if (alive) setState("retrying");
      }
      if (alive) timer = setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return (
    <section className="panel" aria-labelledby="feed-h">
      <h2 id="feed-h">Live events</h2>
      <p className="muted">{state === "live" ? "Connected" : "Reconnecting…"}</p>
      {events.length === 0 ? (
        <p className="muted">Nothing yet. Events appear here as work happens.</p>
      ) : (
        <ol className="events" aria-live="off">
          {events.map((e) => (
            <li key={e.seq}>
              <span className="seq">#{e.seq}</span> <strong>{e.type}</strong>{" "}
              <span className="muted">{e.at?.slice(11, 19)}</span>
              {e.data && <code>{JSON.stringify(e.data).slice(0, 140)}</code>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
