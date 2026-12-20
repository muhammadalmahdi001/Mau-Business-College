import { useEffect, useMemo, useState } from "react";
import { PanelForm } from "../b5/kit/PanelForm";
import { UploadPanel } from "../b5/panels/UploadPanel";
import { GROUPS, PANEL_BY_CODE, PANELS } from "../b5/panels/specs/registry";
import { EventFeed } from "./EventFeed";
import { Login } from "./Login";
import { applySession, clearSession, loadSession, type Session } from "./session";
const SPECIAL: Array<{ id: string; title: string; group: string; code?: string }> = [
  { id: "upload", title: "Upload evidence", group: "Evidence" },
  { id: "events", title: "Live events", group: "Monitoring" },
];
const route = () => decodeURIComponent(location.hash.replace(/^#\/?/, ""));
export function App() {
  const [session, setSession] = useState<Session | null>(() => {
    const s = loadSession();
    applySession(s);
    return s;
  });
  const [current, setCurrent] = useState(route());
  const [q, setQ] = useState("");
  useEffect(() => {
    const on = () => setCurrent(route());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (t: string, c: string) => !needle || `${t} ${c}`.toLowerCase().includes(needle);
    const out: Array<{
      group: string;
      items: Array<{ id: string; title: string; code?: string }>;
    }> = [];
    for (const g of [...GROUPS, "Evidence", "Monitoring"]) {
      const items: Array<{ id: string; title: string; code?: string }> = [
        ...PANELS.filter((p) => p.group === g).map((p) => ({
          id: p.code,
          title: p.title,
          code: p.code as string | undefined,
        })),
        ...SPECIAL.filter((s) => s.group === g).map(
          (s): { id: string; title: string; code?: string } => ({ id: s.id, title: s.title }),
        ),
      ].filter((i) => match(i.title, i.code ?? ""));
      const ex = out.find((o) => o.group === g);
      if (ex) ex.items.push(...items.filter((i) => !ex.items.some((e) => e.id === i.id)));
      else if (items.length) out.push({ group: g, items });
    }
    return out;
  }, [q]);
  if (!session)
    return (
      <Login
        onDone={(s) => {
          setSession(s);
          if (!route()) location.hash = "#/events";
        }}
      />
    );
  const spec = PANEL_BY_CODE[current];
  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <strong>Portfolio of Evidence</strong>
        <span className="muted">
          {session.actor.id} · {session.actor.roles.join(", ")}
        </span>
        <span className="spacer" />
        <button
          type="button"
          onClick={() => {
            clearSession();
            setSession(null);
          }}
        >
          Sign out
        </button>
      </header>
      <nav aria-label="Features">
        <div className="field">
          <label htmlFor="q">Find a feature</label>
          <input
            id="q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="name or code"
          />
        </div>
        {groups.map((g) => (
          <details key={g.group} open={!!q || g.items.some((i) => i.id === current)}>
            <summary>
              {g.group} <span className="count">{g.items.length}</span>
            </summary>
            <ul>
              {g.items.map((i) => (
                <li key={i.id}>
                  <a href={`#/${i.id}`} aria-current={i.id === current ? "page" : undefined}>
                    {i.title}
                    {i.code && <small>{i.code.replace("POE-", "")}</small>}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        ))}
        {groups.length === 0 && <p className="muted">No feature matches “{q}”.</p>}
      </nav>
      <main id="main" tabIndex={-1}>
        {spec ? (
          <PanelForm key={spec.code} spec={spec} />
        ) : current === "upload" ? (
          <UploadPanel />
        ) : current === "events" || !current ? (
          <EventFeed />
        ) : (
          <p>Unknown feature “{current}”.</p>
        )}
      </main>
    </div>
  );
}
