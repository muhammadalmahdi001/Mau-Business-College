import { useEffect, useMemo, useState } from "react";
import {
  AppShell,
  Banner,
  Menu,
  BottomTabs,
  CommandPalette,
  Logo,
  Mark,
  NotificationCentre,
  SideNav,
  SyncStatus,
  TopBar,
  UserMenu,
  type IconName,
  type NavItem,
  type NotificationItem,
  type PaletteItem,
} from "./design";
import { useT } from "./i18n/i18n";
import type { Key } from "./i18n/en";
import { useLocation, useNavigate } from "./router";
import { useSession, type NoticeItem } from "./session";
import { snapshot, subscribe, run, watchConnection } from "./offline";
import { get } from "./api";
import type { SearchResult } from "./f6/models";
import { applyTheme, useTheme } from "./design";

export const noticeText = (
  t: ReturnType<typeof useT>,
  n: Pick<NoticeItem, "kind" | "params">,
): string => {
  const p = n.params as Record<string, string | null>;
  const k = `notice.${n.kind}` as Key;
  const about = `${k}_about` as Key;
  if (n.kind === "feedback_given")
    return p.about
      ? t("notice.feedback_given_about", p)
      : t("notice.feedback_given", { from: p.from ?? "" });
  void about;
  return t(k, p);
};

function usePendingCount(ownerId: string) {
  const [n, setN] = useState(() => snapshot(ownerId).length);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const f = () => setN(snapshot(ownerId).length);
    const un = subscribe(f);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    f();
    return () => {
      un();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [ownerId]);
  const sending = snapshot(ownerId).some((u) => u.status === "sending");
  const failed = snapshot(ownerId).some((u) => u.status === "failed");
  return { pending: n, online, sending, failed };
}

export function Shell({ children }: { children?: any }) {
  const t = useT();
  const { session, notices, unread, markRead, signOut, switchPersona } = useSession();
  const loc = useLocation();
  const go = useNavigate();
  const { setTheme } = useTheme();
  const [palette, setPalette] = useState(false);
  const [found, setFound] = useState<SearchResult[]>([]);
  const ownerId = session!.user.id;
  const sync = usePendingCount(ownerId);
  useEffect(() => watchConnection(ownerId), [ownerId]);
  // Learners can search their own evidence, criteria and feedback from the palette (server-side search, debounced).
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (session!.persona !== "learner" || query.trim().length < 2) {
      setFound([]);
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      get<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(query.trim())}`, ac.signal)
        .then((r) => {
          if (!ac.signal.aborted) setFound(r.results);
        })
        .catch(() => {
          if (!ac.signal.aborted) setFound([]);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [query, session]);

  // "/" opens the palette; "g" then a letter jumps to a screen. Neither fires while someone is typing.
  useEffect(() => {
    let g = 0;
    const per = session!.persona;
    const map: Record<string, string> =
      per === "learner"
        ? { h: "/", p: "/portfolio", a: "/evidence/new", f: "/feedback", m: "/progress" }
        : per === "assessor"
          ? { q: "/", p: "/profile" }
          : per === "coordinator"
            ? { o: "/", l: "/learners", q: "/review", a: "/assessors" }
            : per === "admin"
              ? { o: "/", u: "/users", a: "/audit", h: "/health" }
              : { h: "/" };
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (e.key === "g") {
        g = Date.now();
        return;
      }
      if (g && Date.now() - g < 1200 && map[e.key]) {
        g = 0;
        go(map[e.key]);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [go, session]);

  // Exactly one item is current: the one whose route is the longest match, so "More tasks" is not lit up while a task screen is open.
  const matches = (route: string) =>
    route === "/" ? loc.path === "/" : loc.path === route || loc.path.startsWith(route + "/");
  const currentRoute = session!.navigation
    .filter((n) => matches(n.route))
    .sort((a, b) => b.route.length - a.route.length)[0]?.route;
  const nav: NavItem[] = session!.navigation.map((n) => ({
    id: n.id,
    label: t(n.labelKey as Key),
    icon: n.icon as IconName,
    href: n.route,
    count: n.count ?? undefined,
    current: n.route === currentRoute,
    section: n.section ? t(`navsec.${n.section}` as Key) : undefined,
  }));
  const tabs = nav
    .map((n, i) => ({ n, d: session!.navigation[i] }))
    .filter((x) => x.d.tab)
    .slice(0, 5)
    .map((x) => ({
      ...x.n,
      label: t((x.d.id === "queue" ? "tab.queue" : `tab.${x.d.id}`) as Key),
    }));
  const items: NotificationItem[] = notices.slice(0, 8).map((n) => ({
    id: n.id,
    title: noticeText(t, n),
    at: n.at,
    unread: n.unread,
    href: n.route,
    icon: (n.kind.startsWith("feedback")
      ? "feedback"
      : n.kind.includes("return")
        ? "flag"
        : "bell") as IconName,
  }));
  const palItems: PaletteItem[] = useMemo(
    () => [
      ...nav.map((n) => ({
        id: `go-${n.id}`,
        label: n.label,
        group: t("palette.go"),
        icon: n.icon,
        onSelect: () => go(n.href),
      })),
      ...(session!.persona === "learner"
        ? [
            {
              id: "act-add",
              label: t("palette.add"),
              group: t("palette.actions"),
              icon: "camera" as IconName,
              onSelect: () => go("/evidence/new"),
            },
          ]
        : []),
      {
        id: "act-theme",
        label: t("palette.theme"),
        group: t("palette.actions"),
        icon: "moon" as IconName,
        onSelect: () => {
          const dark =
            document.documentElement.getAttribute("data-theme") === "dark" ||
            (!document.documentElement.getAttribute("data-theme") &&
              matchMedia("(prefers-color-scheme: dark)").matches);
          const next = dark ? "light" : "dark";
          applyTheme(next);
          setTheme(next);
        },
      },
      ...found.map((f) => ({
        id: `srch-${f.kind}-${f.id}`,
        label: f.subtitle ? `${f.title} · ${f.subtitle}` : f.title,
        group: t(`srch.kind.${f.kind}` as Key),
        icon: (f.kind === "feedback"
          ? "feedback"
          : f.kind === "criterion"
            ? "check"
            : "folder") as IconName,
        remote: true,
        onSelect: () => go(f.route),
      })),
      {
        id: "act-out",
        label: t("palette.signout"),
        group: t("palette.actions"),
        icon: "logout" as IconName,
        onSelect: signOut,
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
    ],
    [session, t, found],
  );

  const banner = !sync.online ? (
    <Banner tone="warning">
      <SyncStatus state="offline" pending={sync.pending} />
    </Banner>
  ) : sync.failed ? (
    <Banner
      tone="danger"
      action={
        <a
          href="/evidence/new"
          onClick={(e) => {
            e.preventDefault();
            go("/evidence/new");
          }}
        >
          {t("add.pending.title")}
        </a>
      }
    >
      {t("sync.pending", { count: sync.pending })}
    </Banner>
  ) : sync.pending ? (
    <Banner tone="info">
      <SyncStatus state={sync.sending ? "syncing" : "offline"} pending={sync.pending} />
    </Banner>
  ) : undefined;
  void run;

  return (
    <>
      <AppShell
        mainLabel={undefined}
        banner={banner}
        topbar={
          <TopBar
            brand={<Logo variant="compact" />}
            onNavigate={go}
            onSearch={() => setPalette(true)}
            searchLabel={t(
              session!.persona === "learner"
                ? "nav.search_placeholder"
                : session!.persona === "admin"
                  ? "search.users"
                  : "search.queue",
            )}
            workspaceSwitcher={
              session!.personas.length > 1 ? (
                <Menu
                  label={t("workspace.label")}
                  triggerVariant="tertiary"
                  triggerIcon="layers"
                  items={session!.personas.map((p) => ({
                    id: p,
                    label: t(`role.${p}` as Key),
                    icon: (p === session!.persona ? "check" : undefined) as IconName | undefined,
                    onSelect: () => switchPersona(p),
                  }))}
                >
                  {session!.roleKey ? t(session!.roleKey as Key) : t("workspace.label")}
                </Menu>
              ) : undefined
            }
            notifications={
              <NotificationCentre
                items={items}
                unread={unread}
                onNavigate={go}
                viewAllHref="/notifications"
                viewAllLabel={t("notices.view_all")}
                emptyText={t("notices.empty")}
                onMarkAllRead={() => void markRead()}
                onOpenItem={(i) => {
                  void markRead([i.id]);
                  if (i.href) go(i.href);
                }}
              />
            }
            user={
              <UserMenu
                name={session!.user.name}
                roleLabel={session!.roleKey ? t(session!.roleKey as Key) : ""}
                items={[
                  {
                    id: "profile",
                    label: t("nav.profile"),
                    icon: "user",
                    onSelect: () => go("/profile"),
                  },
                  {
                    id: "out",
                    label: t("profile.sign_out"),
                    icon: "logout",
                    separated: true,
                    onSelect: signOut,
                  },
                ]}
              />
            }
          />
        }
        nav={
          <>
            <div className="poe-sidebrand">
              <Mark size={48} title="MAU Business College" />
              <strong>{t("app.name")}</strong>
              <span>{session!.roleKey ? t(session!.roleKey as Key) : ""}</span>
            </div>
            <SideNav items={nav} onNavigate={go} />
          </>
        }
        tabs={<BottomTabs items={tabs} onNavigate={go} />}
      >
        {children}
      </AppShell>
      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        onQueryChange={setQuery}
        items={palItems}
        placeholder={t("nav.search_placeholder")}
      />
    </>
  );
}
