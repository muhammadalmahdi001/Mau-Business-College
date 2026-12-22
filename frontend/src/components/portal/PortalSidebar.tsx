// A55 (NAV-GRP) — the grouped sidebar menu shared by every portal. Each section has a gold label + icon (Registry, Finance …),
// the section you are in is open, the page you are on has a gold bar, and a search box filters the whole menu.
import { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  groupIndexFor,
  groupNavLinks,
  portalOf,
  groupsFor,
  openActiveNavGroup,
  restoreOpenNavGroups,
  type NavEntry,
  type NavPortal,
} from "../../lib/nav-groups";

const ICONS: Record<string, string> = {
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  users:
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M17 3.5a4 4 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M9 7h6",
  check: "M9 12l2 2 4-4M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
  play: "M5 4l14 8-14 8zM3 21h18",
  coins:
    "M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5",
  badge: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 14l-1.5 7 5-3 5 3-1.5-7",
  shield: "M12 3l8 3v6c0 4.5-3.2 8.3-8 9-4.8-.7-8-4.5-8-9V6z",
  chat: "M4 5h16v11H9l-5 4z",
  cog: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z",
  briefcase: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
};
export function NavIcon({ name, className = "h-4 w-4" }: { name: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name] ?? ICONS.dots} />
    </svg>
  );
}

export default function PortalSidebar({
  links,
  onNavigate,
}: {
  links: NavEntry[];
  onNavigate?: () => void;
}) {
  const { pathname } = useLocation();
  const portal: NavPortal = portalOf(pathname);
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const filtered = useMemo(
    () => (query ? links.filter((l) => l.label.toLowerCase().includes(query)) : links),
    [links, query],
  );
  const groups = useMemo(() => groupNavLinks(portal, filtered), [portal, filtered]);
  const activeKey = useMemo(
    () => groupsFor(portal)[Math.max(0, groupIndexFor(portal, pathname))]?.key,
    [portal, pathname],
  );
  const storageKey = `kv-sidebar-groups:${portal}`;
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return restoreOpenNavGroups(sessionStorage.getItem(storageKey), portal);
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (activeKey) setOpen((o) => openActiveNavGroup(o, activeKey));
  }, [activeKey]);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(open));
    } catch {
      // Sidebar state is a preference; navigation remains usable if storage is unavailable.
    }
  }, [open, storageKey]);
  const isOpen = (key: string) => !!query || open[key] === true;

  // Portals with no grouping (alumni, employer …) keep the plain list.
  if (!groups.length && portal === "other") {
    return (
      <nav aria-label="Portal navigation" className="flex flex-col gap-1 p-4">
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end
            onClick={onNavigate}
            className={({ isActive }) =>
              `rounded-sm px-3 py-2 text-sm font-medium transition-colors ${isActive ? "bg-navy text-paper" : "text-ink/70 hover:bg-navy/[0.06]"}`
            }
          >
            {l.label}
          </NavLink>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label="Portal navigation" className="flex flex-col px-3 pb-4">
      {(portal === "student" || portal === "trainer") && (
        <div className="px-1 pt-3">
          {/* MAU Live Class: a separate door from the portal's own live class pages (BigBlueButton / meeting links).
              A full page load: /oidc/launch.html signs the person in to the Live Class through the portal. */}
          <a
            href="/oidc/launch.html"
            data-testid="go-live-class"
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-navy px-3 py-2 text-sm font-semibold text-paper transition-colors hover:bg-navy-dark"
          >
            <NavIcon name="play" />
            Go to Live Class
          </a>
        </div>
      )}
      <div className="px-1 py-3">
        <label className="sr-only" htmlFor="portal-menu-search">
          Search menu
        </label>
        <div className="flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm focus-within:border-navy">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0 text-ink/40"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            id="portal-menu-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search menu…"
            autoComplete="off"
            className="w-full bg-transparent text-sm outline-none focus-visible:outline-none placeholder:text-ink/40"
          />
        </div>
      </div>
      {groups.length === 0 && (
        <p className="px-3 py-4 text-sm text-ink/50">Nothing in the menu matches “{q}”.</p>
      )}
      {groups.map((grp) => {
        const expanded = isOpen(grp.key);
        const here = grp.key === activeKey;
        return (
          <div key={grp.key} className="mt-1" data-testid={`nav-group-${grp.key}`}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`nav-grp-${grp.key}`}
              onClick={() => setOpen((o) => ({ ...o, [grp.key]: !expanded }))}
              className={`group flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors hover:bg-navy/[0.05] ${here ? "text-gold-dark" : "text-gold-dark/80"}`}
            >
              <NavIcon name={grp.icon} />
              <span className="flex-1">{grp.label}</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={`h-3.5 w-3.5 text-ink/40 transition-transform ${expanded ? "rotate-90" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
            {expanded && (
              <ul id={`nav-grp-${grp.key}`} className="mb-2 ml-3 border-l border-line pl-2">
                {grp.links.map((l) => (
                  <li key={l.to}>
                    <NavLink
                      to={l.to}
                      end
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        `relative my-0.5 block rounded-md px-3 py-1.5 text-[13px] transition-colors ${isActive ? "bg-navy/[0.08] font-semibold text-navy-dark before:absolute before:-left-[9px] before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-gold" : "text-ink/70 hover:bg-navy/[0.05] hover:text-ink"}`
                      }
                    >
                      {l.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
