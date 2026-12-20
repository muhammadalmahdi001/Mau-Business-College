import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ACCOUNT, NAV, NavItem } from "./nav";
import { I } from "../ui/icons";
import { useSession } from "../state/session";
import { initials } from "../lib/format";
import { ROLE_LABEL } from "../lib/labels";
import { Drawer, Button, Empty, Loader } from "../ui/kit";
import { api } from "../api/client";
import { fmtRel } from "../lib/format";
import { useAsync } from "../lib/hooks";

function usePermittedNav(): { title: string; items: NavItem[] }[] {
  const { canAny } = useSession();
  return useMemo(
    () =>
      NAV.map((g) => ({ title: g.title, items: g.items.filter((i) => !i.perm || canAny(...i.perm)) })).filter(
        (g) => g.items.length,
      ),
    [canAny],
  );
}

function CommandPalette({ onClose }: { onClose: () => void }) {
  const groups = usePermittedNav();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const actions: (NavItem & { group: string })[] = [
    ...groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title }))),
    { ...ACCOUNT, group: "Account" },
    {
      to: "/assistant?new=1",
      label: "Start a new conversation",
      icon: I.plus,
      group: "Quick action",
      keywords: "chat",
    },
    { to: "/documents?upload=1", label: "Upload a document", icon: I.upload, group: "Quick action", keywords: "file" },
    {
      to: "/analysis?upload=1",
      label: "Upload a dataset",
      icon: I.upload,
      group: "Quick action",
      keywords: "csv excel",
    },
    {
      to: "/research?new=1",
      label: "Start a research project",
      icon: I.plus,
      group: "Quick action",
      keywords: "thesis",
    },
  ];
  const hits = actions.filter(
    (a) => !q || `${a.label} ${a.keywords || ""} ${a.group}`.toLowerCase().includes(q.toLowerCase()),
  );
  useEffect(() => setIdx(0), [q]);
  const go = (a: NavItem) => {
    onClose();
    nav(a.to);
  };
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ alignItems: "start" }}
    >
      <div className="palette" role="dialog" aria-label="Go to">
        <input
          autoFocus
          placeholder="Go to a screen or start something…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIdx((i) => Math.min(hits.length - 1, i + 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) => Math.max(0, i - 1));
            }
            if (e.key === "Enter" && hits[idx]) go(hits[idx]);
          }}
        />
        <ul>
          {hits.map((h, i) => {
            const Ic = h.icon;
            return (
              <li
                key={h.to + h.label}
                className={i === idx ? "on" : ""}
                onMouseEnter={() => setIdx(i)}
                onClick={() => go(h)}
              >
                <Ic width={18} />
                {h.label}
                <span className="grp">{h.group}</span>
              </li>
            );
          })}
          {!hits.length && <li style={{ cursor: "default" }}>Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}

function Notifications({ onClose }: { onClose: () => void }) {
  const state = useAsync(() => api.get<any>("/res/notifications"), []);
  const items: any[] = Array.isArray(state.data) ? state.data : state.data?.items || [];
  const nav = useNavigate();
  const mark = async (n: any) => {
    try {
      await api.post("/res/notifications/read", { ids: [n.id] });
    } catch {
      /* already read */
    }
    state.reload();
    if (n.project_id) {
      onClose();
      nav(`/research/${n.project_id}`);
    }
  };
  return (
    <Drawer title="Notifications" onClose={onClose}>
      {state.loading && !state.data ? (
        <Loader />
      ) : !items.length ? (
        <Empty title="You're all caught up">
          Reminders, review requests and comments from your research projects appear here.
        </Empty>
      ) : (
        <div className="list">
          {items.map((n) => (
            <div className="item click" key={n.id} onClick={() => mark(n)}>
              <span className={`dot ${n.read_at || n.read ? "" : "info"}`} />
              <div style={{ flex: 1 }}>
                <div>{n.title || n.kind}</div>
                <div className="muted small">{n.body || n.message}</div>
              </div>
              <span className="muted tiny">{fmtRel(n.created_at)}</span>
            </div>
          ))}
          <div className="mt">
            <Button
              size="sm"
              onClick={async () => {
                try {
                  await api.post("/res/notifications/read", {});
                } catch {
                  /* ignore */
                }
                state.reload();
              }}
            >
              Mark all as read
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function Shell() {
  const { me, signOut, maintenance, canAny } = useSession();
  const groups = usePermittedNav();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [bell, setBell] = useState(false);
  const [unread, setUnread] = useState(0);
  const mainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
    mainRef.current?.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    if (!canAny("res.use")) return;
    let alive = true;
    const poll = () =>
      api
        .get<any>("/res/notifications")
        .then((r) => {
          const l: any[] = Array.isArray(r) ? r : r?.items || [];
          if (alive) setUnread(l.filter((n) => !n.read_at && !n.read).length);
        })
        .catch(() => undefined);
    poll();
    const id = setInterval(poll, 60000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [canAny]);

  const current = [...groups.flatMap((g) => g.items), ACCOUNT]
    .filter((i) => (i.to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(i.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];

  return (
    <div className="app">
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <Link to="/" className="brand">
          <img src="/mark-192.png" alt="" />
          <div>
            <div className="name">Spandrel</div>
            <div className="tag-line">MAU Business College</div>
          </div>
        </Link>
        <nav className="nav" aria-label="Main">
          {groups.map((g) => (
            <div className="nav-group" key={g.title}>
              <h6>{g.title}</h6>
              {g.items.map((i) => {
                const Ic = i.icon;
                return (
                  <NavLink
                    key={i.to}
                    to={i.to}
                    end={i.to === "/" || i.to === "/admin"}
                    className={({ isActive }) => (isActive ? "active" : "")}
                  >
                    <Ic />
                    {i.label}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <NavLink
            to="/account"
            className="row"
            style={{ flex: 1, minWidth: 0, color: "inherit", textDecoration: "none" }}
          >
            <div className="avatar">{initials(me?.name || me?.display_name)}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {me?.name || me?.display_name || "Signed in"}
              </div>
              <div className="muted tiny">{ROLE_LABEL[me?.role || ""] || me?.role}</div>
            </div>
          </NavLink>
          <button className="iconbtn" title="Sign out" aria-label="Sign out" onClick={() => signOut()}>
            <I.logout />
          </button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="main" ref={mainRef}>
        {maintenance?.active && (
          <div className="banner">
            <I.alert width={18} /> <b>Maintenance mode.</b>{" "}
            {maintenance.message || "Some actions are paused while the platform is being worked on."}
          </div>
        )}
        <header className="topbar">
          <button className="iconbtn menu-toggle" aria-label="Open menu" onClick={() => setOpen(true)}>
            <I.menu />
          </button>
          <div className="crumbs">
            <span className="star" />
            <b>{current?.label || "Spandrel"}</b>
          </div>
          <div style={{ flex: 1 }} />
          <button className="searchbtn" onClick={() => setPalette(true)}>
            <I.search width={16} />
            <span className="t">Go to…</span>
            <span className="kbd" style={{ marginLeft: "auto" }}>
              Ctrl K
            </span>
          </button>
          {canAny("res.use") && (
            <button className="iconbtn" aria-label="Notifications" onClick={() => setBell(true)}>
              <I.bell />
              {unread > 0 && <span className="pip">{unread > 9 ? "9+" : unread}</span>}
            </button>
          )}
        </header>
        <Outlet />
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {bell && (
        <Notifications
          onClose={() => {
            setBell(false);
          }}
        />
      )}
    </div>
  );
}
