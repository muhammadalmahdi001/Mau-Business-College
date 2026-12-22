import { Link, useLocation } from "react-router-dom";
import { ReactNode, useEffect, useState } from "react";
import Breadcrumbs from "./Breadcrumbs";
import { usePublicSettings } from "../../lib/publicSettings";
import NoticeBanner from "./NoticeBanner";
import { GlobalSearch, NotificationBell, ThemeToggle } from "./HeaderTools";
import { Logo, PrintLetterhead } from "../Logo";
import { canAccessPath } from "../../lib/role-access";
import { isHiddenNav } from "../../lib/nav-visibility";
import { mergeNavLinks } from "../../lib/nav-links"; // A26 UX001
import PortalSidebar from "./PortalSidebar"; // A55 NAV-GRP
import { locationFor, portalOf } from "../../lib/nav-groups";
import { portalNavLinks } from "../../lib/portal-nav-links";
import { getRole, signOut, useCurrentUserSummary } from "../../lib/api";
import { loadAndApplyAccessibility } from "../../lib/accessibility";
import { useDeniedScreens, useEffectiveRoleGrants, useEffectiveRoles } from "./EffectiveRoleContext";

export type PortalLink = { to: string; label: string; icon?: ReactNode };

export default function PortalShell({
  role,
  links,
  children,
  userName,
}: {
  role: string;
  links: PortalLink[];
  children: ReactNode;
  userName: string;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("kv-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  }); // A55 — desktop: hide the sidebar for a wider page
  const { pathname } = useLocation();
  useEffect(() => {
    void loadAndApplyAccessibility();
  }, []); // A10 — saved text size, contrast, font and motion apply on every portal page
  const settings = usePublicSettings();
  const userRole = getRole();
  const userSummary = useCurrentUserSummary();
  const effectiveRoles = useEffectiveRoles();
  const effectiveGrants = useEffectiveRoleGrants();
  const deniedScreens = useDeniedScreens();
  // A26 UX001: admin pages kept their own lists, so newer screens were missing from most menus; every admin page now also gets the shared list.
  const pathPortal = portalOf(pathname);
  const wsPortal =
    pathPortal !== "other"
      ? pathPortal
      : role === "Admin portal" || role === "Administration"
        ? "admin"
        : role === "Trainer portal" || role === "Trainer"
          ? "trainer"
          : role === "Student portal" || role === "Student"
            ? "student"
            : null;
  const base = wsPortal ? portalNavLinks(wsPortal, links) : links;
  const allLinks = wsPortal
    ? mergeNavLinks(base, [{ to: `/${wsPortal}/f`, label: "More tools" }])
    : base;
  const visibleLinks = allLinks.filter(
    (link) =>
      canAccessPath(userRole, link.to, effectiveRoles, effectiveGrants, deniedScreens) &&
      !isHiddenNav(link.to),
  );
  const { branding } = settings;
  const where = locationFor(portalOf(pathname), pathname, visibleLinks); // A55 — "Finance & Assets › General Ledger"
  const initials =
    (userName || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?";
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      const n = !c;
      try {
        localStorage.setItem("kv-sidebar-collapsed", n ? "1" : "0");
      } catch {
        /* ignore */
      }
      return n;
    });
  const flags = settings["feature.flags"]; // Batch 71 — admins can switch these off under System Settings → feature.flags (default on)
  return (
    <div className="flex min-h-screen bg-paper">
      {/* KACC-002 — lets keyboard/screen-reader users skip the sidebar */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-navy focus:shadow"
      >
        Skip to main content
      </a>
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-ink/40 lg:hidden print:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <aside
        id="portal-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-line bg-white transition-transform lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-72 lg:max-w-none print:hidden portal-chrome bg-navy/[0.025] ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:hidden" : "lg:translate-x-0"}`}
      >
        <div className="flex items-start justify-between border-b border-line px-5 py-4">
          <div className="flex flex-col items-center text-center w-full">
            <Link
              to="/"
              className="flex items-center gap-2.5"
              aria-label={branding.institutionName}
            >
              <Logo className="h-12 w-auto" />
            </Link>
            <p className="mt-2 text-sm font-semibold uppercase tracking-wide text-navy-dark">
              {branding.institutionName}
            </p>
            <p className="font-mono text-[11px] uppercase tracking-wide text-ink/50">
              {userSummary.role
                ? userSummary.role.replace(/_/g, " ")
                : role}
            </p>
            {userSummary.department && (
              <p className="mt-1 text-xs text-ink/60">{userSummary.department}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close navigation menu"
            className="shrink-0 rounded p-2 text-ink/70 hover:bg-navy/[0.06] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {["Student portal", "Trainer portal", "Admin portal"].includes(role) && (
          <div className="px-4 pt-3">
            <a
              href="/oidc/launch-poe.html"
              target="_blank"
              rel="noopener"
              className="flex items-center justify-between rounded-md border border-gold/60 bg-gold/10 px-3 py-2 text-sm font-semibold text-navy-dark hover:bg-gold/20"
            >
              <span>Portfolio of Evidence</span>
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        )}
        <PortalSidebar links={visibleLinks} onNavigate={() => setMobileMenuOpen(false)} />
        <div className="mt-auto border-t border-line p-4">
          <Link to="/" className="text-xs text-ink/50 hover:text-ink">
            ← Back to public site
          </Link>
          {branding.footerText && (
            <p className="mt-3 text-[11px] leading-snug text-ink/40">{branding.footerText}</p>
          )}
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-2 border-b border-line bg-white px-3 sm:px-6 print:hidden portal-chrome">
          <button
            type="button"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="portal-sidebar"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-ink/70 hover:bg-navy/[0.06] lg:hidden"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              {mobileMenuOpen ? (
                <path d="m6 6 12 12M18 6 6 18" />
              ) : (
                <path d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
          <button
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="portal-sidebar"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-ink/70 hover:bg-navy/[0.06] lg:flex"
            onClick={toggleCollapsed}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          {where ? (
            <p className="hidden min-w-0 truncate text-sm md:block" data-testid="portal-location">
              {where.group !== where.page && (
                <>
                  <span className="text-ink/50">{where.group}</span>
                  <span aria-hidden="true" className="mx-1.5 text-ink/30">
                    ›
                  </span>
                </>
              )}
              <span className="font-semibold text-navy-dark">{where.page}</span>
            </p>
          ) : (
            <p className="hidden text-sm text-ink/60 md:block">Welcome back, {userName}</p>
          )}
          {flags["ui.global-search"] !== false ? <GlobalSearch /> : <span />}
          <span className="flex items-center gap-1">
            {flags["ui.theme-toggle"] !== false && <ThemeToggle />}
            <NotificationBell />
          </span>
          <span className="hidden items-center gap-2 md:flex" title={userName}>
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-paper"
            >
              {initials}
            </span>
            <span className="max-w-[10rem] truncate text-sm font-medium leading-tight">
              {userName}
            </span>
          </span>
          <button
            onClick={() => {
              void signOut();
            }}
            className="text-sm font-medium text-ink/60 hover:text-ink"
          >
            Sign out
          </button>
          <button
            onClick={() => {
              void signOut(true);
            }}
            title="End your session on every device"
            className="hidden text-xs text-ink/45 hover:text-ink md:inline"
          >
            All devices
          </button>
        </header>
        <NoticeBanner />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:p-10"
        >
          <PrintLetterhead />
          <Breadcrumbs />
          {children}
        </main>
      </div>
    </div>
  );
}
