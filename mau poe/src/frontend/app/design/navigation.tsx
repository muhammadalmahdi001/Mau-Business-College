import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar, Badge, CountBadge } from "./display";
import { Button, IconButton, Menu, type MenuItem } from "./actions";
import { Icon, type IconName } from "./icons";
import { Mark, Logo } from "./Logo";
import { Popover } from "./popover";
import { EmptyState } from "./feedback";
import { useLabels, useDesign } from "./provider";
import { useFocusTrap, useScrollLock, useStableId, focusableIn } from "./hooks";
import { relativeDay } from "./format";
import { cx } from "./cx";

type Navigate = (href: string) => void;
/** Lets a link behave like a router link: plain left-clicks go through onNavigate, modified clicks keep browser behaviour. */
function onLinkClick(href: string, onNavigate?: Navigate) {
  return (e: any) => {
    if (
      !onNavigate ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    e.preventDefault();
    onNavigate(href);
  };
}

/* ---------------------------------- Skip link ---------------------------------- */
export function SkipLink({ targetId = "main", label }: { targetId?: string; label?: string }) {
  const labels = useLabels();
  return (
    <a
      className="poe-skip"
      href={`#${targetId}`}
      onClick={(e: any) => {
        const el = document.getElementById(targetId);
        if (el) {
          e.preventDefault();
          el.focus();
          el.scrollIntoView?.();
        }
      }}
    >
      {label ?? labels.skipToContent}
    </a>
  );
}

/* ---------------------------------- Breadcrumb ---------------------------------- */
export interface Crumb {
  label: string;
  href?: string;
}
export function Breadcrumb({ items, onNavigate }: { items: Crumb[]; onNavigate?: Navigate }) {
  const labels = useLabels();
  if (!items.length) return null;
  return (
    <nav aria-label={labels.breadcrumb} className="poe-crumbs">
      <ol>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`}>
              {c.href && !last ? (
                <a href={c.href} onClick={onLinkClick(c.href, onNavigate)}>
                  {c.label}
                </a>
              ) : (
                <span aria-current={last ? "page" : undefined}>{c.label}</span>
              )}
              {!last ? <Icon name="chevron-right" size={14} className="poe-crumbs__sep" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ---------------------------------- Page header ---------------------------------- */
export interface PageHeaderProps {
  title: any;
  purpose?: any;
  breadcrumb?: Crumb[];
  onNavigate?: Navigate;
  /** The one filled button of the screen. */ primaryAction?: any;
  secondaryActions?: any;
  display?: boolean;
  titleId?: string;
  className?: string;
}
/** Every screen opens with the person's next action: title, one purpose line, one primary action on the right. */
export function PageHeader({
  title,
  purpose,
  breadcrumb,
  onNavigate,
  primaryAction,
  secondaryActions,
  display,
  titleId,
  className,
}: PageHeaderProps) {
  return (
    <header className={cx("poe-pagehead", className)}>
      {breadcrumb?.length ? <Breadcrumb items={breadcrumb} onNavigate={onNavigate} /> : null}
      <div className="poe-pagehead__row">
        <div className="poe-pagehead__titles">
          <h1
            id={titleId}
            className={cx("poe-pagehead__title", display && "poe-display is-display")}
            tabIndex={-1}
          >
            {title}
          </h1>
          {purpose ? <p className="poe-pagehead__purpose">{purpose}</p> : null}
        </div>
        {primaryAction || secondaryActions ? (
          <div className="poe-pagehead__actions">
            {secondaryActions}
            {primaryAction}
          </div>
        ) : null}
      </div>
    </header>
  );
}

/* ---------------------------------- Side navigation ---------------------------------- */
export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  href: string;
  count?: number;
  countLabel?: string;
  current?: boolean;
  /** Heading of the group this item belongs to. Consecutive items with the same heading are shown together under it. */ section?: string;
}
export interface SideNavProps {
  items: NavItem[];
  onNavigate?: Navigate;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  label?: string;
  footer?: any;
  className?: string;
}
/** Splits items into runs that share a heading (items without one form a run with no heading). */
export function groupItems(items: NavItem[]): Array<{ section?: string; items: NavItem[] }> {
  const out: Array<{ section?: string; items: NavItem[] }> = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.section === it.section) last.items.push(it);
    else out.push({ section: it.section, items: [it] });
  }
  return out;
}
export function SideNav({
  items,
  onNavigate,
  collapsed,
  onToggleCollapsed,
  label,
  footer,
  className,
}: SideNavProps) {
  const labels = useLabels();
  const gid = useStableId("snav");
  return (
    <nav
      className={cx("poe-sidenav", collapsed && "is-collapsed", className)}
      aria-label={label ?? labels.mainNavigation}
    >
      {groupItems(items).map((g, gi) => (
        <div key={gi} className="poe-sidenav__group">
          {g.section ? (
            <p className="poe-sidenav__heading" id={`${gid}-h${gi}`}>
              {g.section}
            </p>
          ) : null}
          <ul
            className="poe-sidenav__list"
            role="list"
            aria-labelledby={g.section ? `${gid}-h${gi}` : undefined}
          >
            {g.items.map((it) => (
              <li key={it.id}>
                <a
                  href={it.href}
                  className={cx("poe-sidenav__item", it.current && "is-current")}
                  aria-current={it.current ? "page" : undefined}
                  onClick={onLinkClick(it.href, onNavigate)}
                  title={collapsed ? it.label : undefined}
                >
                  <Icon name={it.icon} size={22} />
                  <span className="poe-sidenav__label">{it.label}</span>
                  {it.count ? (
                    <CountBadge
                      count={it.count}
                      tone="accent"
                      label={it.countLabel ?? `${it.count} ${labels.unread}`}
                      className="poe-sidenav__count"
                    />
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {footer ? <div className="poe-sidenav__footer">{footer}</div> : null}
      {onToggleCollapsed ? (
        <button
          type="button"
          className="poe-sidenav__toggle"
          onClick={onToggleCollapsed}
          aria-pressed={!!collapsed}
          aria-label={collapsed ? labels.expandNav : labels.collapseNav}
        >
          <Icon name={collapsed ? "chevron-right" : "chevron-left"} size={18} />
          <span className="poe-sidenav__label">
            {collapsed ? labels.expandNav : labels.collapseNav}
          </span>
        </button>
      ) : null}
    </nav>
  );
}

/* ---------------------------------- Bottom tabs (phones) ---------------------------------- */
export function BottomTabs({
  items,
  onNavigate,
  label,
}: {
  items: NavItem[];
  onNavigate?: Navigate;
  label?: string;
}) {
  const labels = useLabels();
  const shown = items.slice(0, 5);
  return (
    <nav className="poe-tabbar" aria-label={label ?? labels.mobileNavigation}>
      <ul role="list">
        {shown.map((it) => (
          <li key={it.id}>
            <a
              href={it.href}
              className={cx("poe-tabbar__item", it.current && "is-current")}
              aria-current={it.current ? "page" : undefined}
              onClick={onLinkClick(it.href, onNavigate)}
            >
              <span className="poe-tabbar__icon">
                <Icon name={it.icon} size={24} />
                {it.count ? (
                  <CountBadge
                    count={it.count}
                    tone="accent"
                    label={it.countLabel ?? `${it.count} ${labels.unread}`}
                    className="poe-tabbar__count"
                  />
                ) : null}
              </span>
              <span className="poe-tabbar__label">{it.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ---------------------------------- Notification centre ---------------------------------- */
export interface NotificationItem {
  id: string;
  title: string;
  body?: string;
  at: string;
  unread: boolean;
  href?: string;
  icon?: IconName;
}
export interface NotificationCentreProps {
  items: NotificationItem[];
  unread: number;
  onOpenItem?: (item: NotificationItem) => void;
  onMarkAllRead?: () => void;
  viewAllHref?: string;
  viewAllLabel?: string;
  onNavigate?: Navigate;
  emptyText?: string;
}
export function NotificationCentre({
  items,
  unread,
  onOpenItem,
  onMarkAllRead,
  viewAllHref,
  viewAllLabel,
  onNavigate,
  emptyText,
}: NotificationCentreProps) {
  const labels = useLabels();
  const { locale, timeZone } = useDesign();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useStableId("nc");
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const words = { today: labels.today, yesterday: labels.yesterday, tomorrow: labels.tomorrow };
  return (
    <span className="poe-notif" ref={anchor}>
      <button
        ref={trigger}
        type="button"
        className="poe-notif__bell"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={
          unread ? `${labels.notifications}, ${unread} ${labels.unread}` : labels.notifications
        }
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="bell" size={22} />
        {unread > 0 ? (
          <CountBadge count={unread} tone="danger" className="poe-notif__count" />
        ) : null}
      </button>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        align="end"
        className="poe-notif__popover"
        id={id}
        role="dialog"
        aria-label={labels.notifications}
        onKeyDown={(e: any) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
      >
        <div className="poe-notif__panel">
          <div className="poe-notif__head">
            <h2 className="poe-notif__title">{labels.notifications}</h2>
            {onMarkAllRead && unread > 0 ? (
              <button type="button" className="poe-link" onClick={onMarkAllRead}>
                {labels.markAllRead}
              </button>
            ) : null}
          </div>
          {items.length ? (
            <ul role="list" className="poe-notif__list">
              {items.map((n) => (
                <li key={n.id}>
                  <a
                    href={n.href ?? "#"}
                    className={cx("poe-notif__item", n.unread && "is-unread")}
                    onClick={(e: any) => {
                      onOpenItem?.(n);
                      if (n.href) onLinkClick(n.href, onNavigate)(e);
                      else e.preventDefault();
                      setOpen(false);
                    }}
                  >
                    <span className="poe-notif__icon">
                      <Icon name={n.icon ?? "message"} size={18} />
                    </span>
                    <span className="poe-notif__text">
                      <span className="poe-notif__item-title">
                        {n.unread ? <span className="poe-sr-only">{labels.unread}: </span> : null}
                        {n.title}
                      </span>
                      {n.body ? <span className="poe-notif__body">{n.body}</span> : null}
                      <span className="poe-notif__time poe-tnum">
                        {relativeDay(n.at, new Date(), words, locale, timeZone)}
                      </span>
                    </span>
                    {n.unread ? <span className="poe-notif__dot" aria-hidden="true" /> : null}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="poe-notif__empty">{emptyText ?? labels.notificationsEmpty}</p>
          )}
          {viewAllHref ? (
            <div className="poe-notif__foot">
              <a
                href={viewAllHref}
                className="poe-link"
                onClick={(e: any) => {
                  onLinkClick(viewAllHref, onNavigate)(e);
                  setOpen(false);
                }}
              >
                {viewAllLabel ?? labels.notifications}
              </a>
            </div>
          ) : null}
        </div>
      </Popover>
    </span>
  );
}

/* ---------------------------------- User menu ---------------------------------- */
export interface UserMenuProps {
  name: string;
  roleLabel: string;
  items: MenuItem[];
  avatarSrc?: string;
}
export function UserMenu({ name, roleLabel, items, avatarSrc }: UserMenuProps) {
  const labels = useLabels();
  return (
    <Menu
      items={items}
      label={labels.userMenu}
      align="end"
      triggerVariant="tertiary"
      className="poe-usermenu"
    >
      <Avatar name={name} src={avatarSrc} size={32} />
      <span className="poe-usermenu__text">
        <span className="poe-usermenu__name">{name}</span>
        <span className="poe-usermenu__role">{roleLabel}</span>
      </span>
    </Menu>
  );
}

/* ---------------------------------- Top bar ---------------------------------- */
export interface TopBarProps {
  brand?: any;
  brandHref?: string;
  onNavigate?: Navigate;
  onSearch?: () => void;
  searchLabel?: string;
  workspaceSwitcher?: any;
  notifications?: any;
  help?: any;
  user?: any;
  extra?: any;
}
export function TopBar({
  brand,
  brandHref = "/",
  onNavigate,
  onSearch,
  searchLabel,
  workspaceSwitcher,
  notifications,
  help,
  user,
  extra,
}: TopBarProps) {
  const labels = useLabels();
  return (
    <header className="poe-topbar">
      <a
        href={brandHref}
        className="poe-topbar__brand"
        onClick={onLinkClick(brandHref, onNavigate)}
      >
        {brand ?? <Logo variant="compact" />}
      </a>
      {onSearch ? (
        <button
          type="button"
          className="poe-topbar__search"
          onClick={onSearch}
          aria-label={searchLabel ?? labels.search}
          aria-keyshortcuts="/"
        >
          <Icon name="search" size={20} />
          <span className="poe-topbar__search-text">{searchLabel ?? labels.searchPlaceholder}</span>
          <kbd className="poe-topbar__kbd" aria-hidden="true">
            /
          </kbd>
        </button>
      ) : (
        <span className="poe-topbar__spacer" />
      )}
      <div className="poe-topbar__actions">
        {workspaceSwitcher}
        {extra}
        {help}
        {notifications}
        {user}
      </div>
    </header>
  );
}

/* ---------------------------------- Command palette ---------------------------------- */
export interface PaletteItem {
  id: string;
  label: string;
  group?: string;
  icon?: IconName;
  hint?: string;
  keywords?: string;
  /** Result from the server: shown whatever the typed text is. */ remote?: boolean;
  onSelect: () => void;
}
export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: PaletteItem[];
  placeholder?: string;
  /** Called with the typed text, so a screen can fetch matching results. */ onQueryChange?: (
    q: string,
  ) => void;
}
export function CommandPalette({
  open,
  onClose,
  items,
  placeholder,
  onQueryChange,
}: CommandPaletteProps) {
  const labels = useLabels();
  const id = useStableId("cp");
  const box = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  useFocusTrap(box, open, { initialFocus: () => input.current });
  useScrollLock(open);
  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);
  useEffect(() => {
    onQueryChange?.(open ? q : ""); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.remote ||
        !n ||
        `${i.label} ${i.keywords ?? ""} ${i.group ?? ""}`.toLowerCase().includes(n),
    );
  }, [items, q]);
  useEffect(() => {
    setActive(0);
  }, [q]);
  if (!open) return null;
  const groups: Array<{ name: string; rows: Array<{ item: PaletteItem; index: number }> }> = [];
  shown.forEach((item, index) => {
    const name = item.group ?? "";
    let g = groups.find((x) => x.name === name);
    if (!g) {
      g = { name, rows: [] };
      groups.push(g);
    }
    g.rows.push({ item, index });
  });
  const run = (i?: PaletteItem) => {
    if (!i) return;
    onClose();
    i.onSelect();
  };
  const key = (e: any) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(Math.max(0, shown.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  return createPortal(
    <div
      className="poe-overlay poe-palette__overlay"
      onMouseDown={(e: any) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={labels.commandPalette}
        className="poe-palette"
        onKeyDown={key}
      >
        <div className="poe-palette__field">
          <Icon name="search" size={20} />
          <input
            ref={input}
            className="poe-palette__input"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-l`}
            aria-activedescendant={shown[active] ? `${id}-o${active}` : undefined}
            aria-autocomplete="list"
            value={q}
            placeholder={placeholder ?? labels.searchPlaceholder}
            onChange={(e: any) => setQ(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <p className="poe-sr-only" id={`${id}-h`}>
          {labels.commandPaletteHint}
        </p>
        <div className="poe-palette__results">
          <ul
            id={`${id}-l`}
            role="listbox"
            aria-label={labels.commandPalette}
            className="poe-palette__list"
          >
            {groups.map((g) => (
              <li key={g.name || "_"} role="presentation">
                {g.name ? (
                  <div className="poe-palette__group" role="presentation">
                    {g.name}
                  </div>
                ) : null}
                <ul role="presentation">
                  {g.rows.map(({ item, index }) => (
                    <li
                      key={item.id}
                      id={`${id}-o${index}`}
                      role="option"
                      aria-selected={index === active}
                      className={cx("poe-palette__item", index === active && "is-active")}
                      onMouseMove={() => setActive(index)}
                      onClick={() => run(item)}
                    >
                      <Icon name={item.icon ?? "arrow-right"} size={18} />
                      <span className="poe-palette__label">{item.label}</span>
                      {item.hint ? <span className="poe-palette__hint">{item.hint}</span> : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {!shown.length ? <p className="poe-palette__empty">{labels.noResults}</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------- App shell ---------------------------------- */
export interface AppShellProps {
  topbar: any;
  nav: any;
  tabs?: any;
  banner?: any;
  collapsed?: boolean;
  children?: any;
  /** Width of the content column: 'work' 1200px, 'read' 720px, 'full' no limit. */
  width?: "work" | "read" | "full";
  mainLabel?: string;
  skipLink?: any;
}
export function AppShell({
  topbar,
  nav,
  tabs,
  banner,
  collapsed,
  children,
  width = "work",
  mainLabel,
  skipLink,
}: AppShellProps) {
  return (
    <div className={cx("poe-shell", collapsed && "is-collapsed")}>
      {skipLink ?? <SkipLink />}
      <div className="poe-shell__top">{topbar}</div>
      <aside className="poe-shell__nav">{nav}</aside>
      <main id="main" tabIndex={-1} className="poe-shell__main" aria-label={mainLabel}>
        {banner}
        <div className={cx("poe-shell__content", `is-${width}`)}>{children}</div>
      </main>
      {tabs ? <div className="poe-shell__tabs">{tabs}</div> : null}
    </div>
  );
}
