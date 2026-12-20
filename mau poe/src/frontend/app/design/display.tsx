import { forwardRef, useState } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { useLabels, useDesign } from "./provider";
import { useStableId, useRovingFocus } from "./hooks";
import { hashIndex, initials, formatDateTime } from "./format";

/* ------------------------------ Layout atoms ------------------------------ */
export function VisuallyHidden({ children, as: Tag = "span" }: { children?: any; as?: any }) {
  return <Tag className="poe-sr-only">{children}</Tag>;
}
export function Divider({ className, vertical }: { className?: string; vertical?: boolean }) {
  return <hr className={cx("poe-divider", vertical && "is-vertical", className)} />;
}

export interface HeadingProps {
  /** The semantic level (1 to 4). Keep one h1 per page and do not skip levels. */
  level: 1 | 2 | 3 | 4;
  /** Visual size when it differs from the level. */
  look?: "display" | "h1" | "h2" | "h3" | "h4" | "eyebrow";
  children?: any;
  className?: string;
  id?: string;
  tabIndex?: number;
}
/** Semantic heading with the design system's type scale. `look="display"` uses the serif for big moments like the greeting. */
export const Heading = forwardRef<HTMLHeadingElement, HeadingProps>(function Heading(
  { level, look, children, className, ...rest }: HeadingProps,
  ref: any,
) {
  const Tag: any = `h${level}`;
  return (
    <Tag
      ref={ref}
      className={cx("poe-heading", `poe-heading--${look ?? `h${level}`}`, className)}
      {...rest}
    >
      {children}
    </Tag>
  );
});

/* ------------------------------ Card ------------------------------ */
export interface CardProps {
  variant?: "plain" | "tinted" | "interactive" | "flat";
  padding?: "none" | "sm" | "md" | "lg";
  as?: any;
  href?: string;
  onClick?: (e: any) => void;
  className?: string;
  children?: any;
  [k: string]: any;
}
export function Card({
  variant = "plain",
  padding = "md",
  as,
  href,
  onClick,
  className,
  children,
  ...rest
}: CardProps) {
  const Comp: any =
    as ?? (href ? "a" : onClick && variant === "interactive" ? "button" : "section");
  return (
    <Comp
      className={cx("poe-card", `poe-card--${variant}`, `poe-card--pad-${padding}`, className)}
      {...(href ? { href } : {})}
      {...(Comp === "button" ? { type: "button" } : {})}
      onClick={onClick}
      {...rest}
    >
      {children}
    </Comp>
  );
}
export interface CardHeaderProps {
  title: any;
  kicker?: string;
  /** Right-hand slot: a tertiary Button, a date, a chip. */ action?: any;
  level?: 2 | 3 | 4;
  className?: string;
  id?: string;
}
export function CardHeader({ title, kicker, action, level = 2, className, id }: CardHeaderProps) {
  return (
    <header className={cx("poe-card__header", className)}>
      <div className="poe-card__titles">
        {kicker ? <p className="poe-eyebrow">{kicker}</p> : null}
        <Heading level={level} look="h3" id={id}>
          {title}
        </Heading>
      </div>
      {action ? <div className="poe-card__action">{action}</div> : null}
    </header>
  );
}
export function CardBody({ children, className }: { children?: any; className?: string }) {
  return <div className={cx("poe-card__body", className)}>{children}</div>;
}
export function CardFooter({ children, className }: { children?: any; className?: string }) {
  return <footer className={cx("poe-card__footer", className)}>{children}</footer>;
}

export interface StatCardProps {
  label: string;
  value: any;
  caption?: string;
  icon?: IconName;
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
  href?: string;
  onClick?: (e: any) => void;
  className?: string;
}
/** One number that matters, with a label. The number uses tabular figures in the display serif. */
export function StatCard({
  label,
  value,
  caption,
  icon,
  tone = "neutral",
  href,
  onClick,
  className,
}: StatCardProps) {
  const interactive = !!(href || onClick);
  return (
    <Card
      variant={interactive ? "interactive" : "plain"}
      href={href}
      onClick={onClick}
      className={cx("poe-stat", `poe-stat--${tone}`, className)}
    >
      <span className="poe-stat__top">
        <span className="poe-stat__label">{label}</span>
        {icon ? (
          <span className="poe-stat__icon">
            <Icon name={icon} size={18} />
          </span>
        ) : null}
      </span>
      <span className="poe-stat__value poe-display poe-tnum">{value}</span>
      {caption ? <span className="poe-stat__caption">{caption}</span> : null}
    </Card>
  );
}

/* ------------------------------ Progress ------------------------------ */
export interface ProgressBarProps {
  /** 0 to 100. */ value: number;
  /** Label above the bar, left. */ label?: string;
  /** Text under the bar, left ("3 of 5 criteria covered"). Also the spoken value. */ caption?: string;
  /** Text under the bar, right ("Target date 28 Nov"). */ aside?: string;
  showValue?: boolean;
  size?: "md" | "lg";
  tone?: "brand" | "accent" | "success";
  /** Name for the bar when no label is shown. */ ariaLabel?: string;
  className?: string;
}
export function ProgressBar({
  value,
  label,
  caption,
  aside,
  showValue = true,
  size = "md",
  tone = "brand",
  ariaLabel,
  className,
}: ProgressBarProps) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const id = useStableId("pb");
  return (
    <div
      className={cx("poe-progress", `poe-progress--${size}`, `poe-progress--${tone}`, className)}
    >
      {label || showValue ? (
        <div className="poe-progress__head">
          {label ? (
            <span id={`${id}-l`} className="poe-progress__label">
              {label}
            </span>
          ) : (
            <span />
          )}
          {showValue ? (
            <span className="poe-progress__value poe-tnum" aria-hidden="true">
              {v}%
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        className="poe-progress__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v}
        aria-valuetext={caption ? `${v}%, ${caption}` : `${v}%`}
        aria-labelledby={label ? `${id}-l` : undefined}
        aria-label={label ? undefined : ariaLabel}
      >
        <span className="poe-progress__fill" style={{ width: `${v}%` }} />
      </div>
      {caption || aside ? (
        <div className="poe-progress__foot">
          <span className="poe-tnum">{caption}</span>
          {aside ? <span className="poe-tnum">{aside}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export interface ProgressRingProps {
  value: number;
  size?: number;
  label?: string;
  children?: any;
  className?: string;
}
export function ProgressRing({ value, size = 96, label, children, className }: ProgressRingProps) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const stroke = Math.max(6, size / 11);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div
      className={cx("poe-ring", className)}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--brand-text)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="poe-ring__value poe-display poe-tnum">{children ?? `${v}%`}</span>
    </div>
  );
}

/* ------------------------------ Chips and badges ------------------------------ */
export type StatusType =
  | "covered"
  | "waiting"
  | "missing"
  | "provisional"
  | "returned"
  | "info"
  | "draft"
  | "accepted"
  | "submitted"
  | "neutral";
const STATUS: Record<
  StatusType,
  { icon: IconName; tone: string; key: keyof ReturnType<typeof useLabels> }
> = {
  covered: { icon: "check", tone: "success", key: "statusCovered" },
  accepted: { icon: "check", tone: "success", key: "statusAccepted" },
  waiting: { icon: "clock", tone: "warning", key: "statusWaiting" },
  submitted: { icon: "clock", tone: "warning", key: "statusSubmitted" },
  missing: { icon: "alert", tone: "danger", key: "statusMissing" },
  returned: { icon: "refresh", tone: "danger", key: "statusReturned" },
  provisional: { icon: "info", tone: "info", key: "statusProvisional" },
  info: { icon: "info", tone: "info", key: "statusInfo" },
  draft: { icon: "pencil", tone: "neutral", key: "statusDraft" },
  neutral: { icon: "minus", tone: "neutral", key: "statusNeutral" },
};
export interface StatusChipProps {
  type: StatusType;
  /** Override the default word, e.g. "Returned by Asha". */ label?: string;
  size?: "sm" | "md";
  className?: string;
}
/** Status is never colour alone: icon, word and colour together. */
export function StatusChip({ type, label, size = "md", className }: StatusChipProps) {
  const labels: any = useLabels();
  const s = STATUS[type];
  return (
    <span className={cx("poe-chip", `poe-chip--${s.tone}`, `poe-chip--${size}`, className)}>
      <Icon name={s.icon} size={size === "sm" ? 12 : 14} strokeWidth={2.2} />
      <span>{label ?? labels[s.key]}</span>
    </span>
  );
}
export interface BadgeProps {
  tone?: "neutral" | "brand" | "accent" | "info";
  children?: any;
  className?: string;
}
/** A small plain label such as "Provisional" or "New". For status use StatusChip. */
export function Badge({ tone = "neutral", children, className }: BadgeProps) {
  return <span className={cx("poe-badge", `poe-badge--${tone}`, className)}>{children}</span>;
}
export interface CountBadgeProps {
  count: number;
  /** amber in navigation, danger on the bell. */ tone?: "accent" | "danger" | "neutral";
  max?: number;
  /** Spoken text, e.g. "2 unread". */ label?: string;
  className?: string;
}
export function CountBadge({
  count,
  tone = "accent",
  max = 99,
  label,
  className,
}: CountBadgeProps) {
  if (count <= 0) return null;
  return (
    <span className={cx("poe-count", `poe-count--${tone}`, "poe-tnum", className)}>
      <span aria-hidden="true">{count > max ? `${max}+` : count}</span>
      {label ? <span className="poe-sr-only">{label}</span> : null}
    </span>
  );
}

export interface AvatarProps {
  name: string;
  src?: string;
  size?: 24 | 32 | 40 | 48 | 64;
  className?: string;
  /** Hide from screen readers when the name is shown next to it. */ decorative?: boolean;
}
export function Avatar({ name, src, size = 40, className, decorative = true }: AvatarProps) {
  const n = hashIndex(name, 5) + 1;
  return (
    <span
      className={cx("poe-avatar", className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.4),
        background: `var(--tint-${n})`,
        color: `var(--tint-${n}-ink)`,
      }}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
    >
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

/* ------------------------------ Tabs (APG, automatic activation) ------------------------------ */
export interface TabItem {
  id: string;
  label: string;
  content: any;
  count?: number;
  disabled?: boolean;
}
export interface TabsProps {
  tabs: TabItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  label?: string;
  className?: string;
}
export function Tabs({ tabs, value, defaultValue, onChange, label, className }: TabsProps) {
  const base = useStableId("tabs");
  const [inner, setInner] = useState(defaultValue ?? tabs[0]?.id);
  const current = value ?? inner;
  const idx = Math.max(
    0,
    tabs.findIndex((t) => t.id === current),
  );
  const rov = useRovingFocus(tabs.length, {
    initial: idx,
    onMove: (i: number) => {
      const t = tabs[i];
      if (t && !t.disabled) {
        setInner(t.id);
        onChange?.(t.id);
      }
    },
  });
  return (
    <div className={cx("poe-tabs", className)}>
      <div
        role="tablist"
        aria-label={label}
        className="poe-tabs__list"
        onKeyDown={rov.onKeyDown as any}
      >
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={rov.register(i) as any}
            type="button"
            role="tab"
            id={`${base}-t-${t.id}`}
            aria-selected={t.id === current}
            aria-controls={`${base}-p-${t.id}`}
            tabIndex={t.id === current ? 0 : -1}
            disabled={t.disabled}
            className={cx("poe-tabs__tab", t.id === current && "is-selected")}
            onClick={() => {
              rov.setIndex(i);
              setInner(t.id);
              onChange?.(t.id);
            }}
          >
            <span>{t.label}</span>
            {t.count != null ? <span className="poe-tabs__count poe-tnum">{t.count}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${base}-p-${t.id}`}
          aria-labelledby={`${base}-t-${t.id}`}
          hidden={t.id !== current}
          tabIndex={0}
          className="poe-tabs__panel"
        >
          {t.id === current ? t.content : null}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ Accordion ------------------------------ */
export interface AccordionItem {
  id: string;
  title: any;
  content: any;
  meta?: any;
}
export interface AccordionProps {
  items: AccordionItem[];
  multiple?: boolean;
  defaultOpen?: string[];
  headingLevel?: 2 | 3 | 4;
  className?: string;
}
export function Accordion({
  items,
  multiple = true,
  defaultOpen = [],
  headingLevel = 3,
  className,
}: AccordionProps) {
  const base = useStableId("acc");
  const [open, setOpen] = useState<string[]>(defaultOpen);
  const H: any = `h${headingLevel}`;
  const toggle = (id: string) =>
    setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : multiple ? [...o, id] : [id]));
  return (
    <div className={cx("poe-accordion", className)}>
      {items.map((it) => {
        const isOpen = open.includes(it.id);
        return (
          <div key={it.id} className={cx("poe-accordion__item", isOpen && "is-open")}>
            <H className="poe-accordion__heading">
              <button
                type="button"
                id={`${base}-b-${it.id}`}
                className="poe-accordion__button"
                aria-expanded={isOpen}
                aria-controls={`${base}-r-${it.id}`}
                onClick={() => toggle(it.id)}
              >
                <span className="poe-accordion__title">{it.title}</span>
                {it.meta ? <span className="poe-accordion__meta">{it.meta}</span> : null}
                <Icon name="chevron-down" size={20} className="poe-accordion__chev" />
              </button>
            </H>
            <div
              role="region"
              id={`${base}-r-${it.id}`}
              aria-labelledby={`${base}-b-${it.id}`}
              hidden={!isOpen}
              className="poe-accordion__panel"
            >
              {isOpen ? it.content : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------ Timeline, key-value list ------------------------------ */
export interface TimelineItem {
  id: string;
  /** ISO date-time or ready-made text. */ time: string;
  title: any;
  body?: any;
  icon?: IconName;
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
}
export function Timeline({
  items,
  className,
  label,
}: {
  items: TimelineItem[];
  className?: string;
  label?: string;
}) {
  const { locale, timeZone } = useDesign();
  return (
    <ol className={cx("poe-timeline", className)} aria-label={label}>
      {items.map((it) => (
        <li key={it.id} className={cx("poe-timeline__item", `is-${it.tone ?? "neutral"}`)}>
          <span className="poe-timeline__dot" aria-hidden="true">
            <Icon name={it.icon ?? "check"} size={14} strokeWidth={2.2} />
          </span>
          <div className="poe-timeline__main">
            <p className="poe-timeline__title">{it.title}</p>
            {it.body ? <div className="poe-timeline__body">{it.body}</div> : null}
            <time className="poe-timeline__time poe-tnum" dateTime={it.time}>
              {/^\d{4}-\d{2}-\d{2}T/.test(it.time)
                ? formatDateTime(it.time, locale, timeZone)
                : it.time}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}
export interface KeyValueItem {
  label: string;
  value: any;
}
export function KeyValueList({
  items,
  className,
  columns = 1,
}: {
  items: KeyValueItem[];
  className?: string;
  columns?: 1 | 2;
}) {
  return (
    <dl className={cx("poe-kv", columns === 2 && "poe-kv--2", className)}>
      {items.map((it) => (
        <div key={it.label} className="poe-kv__row">
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------ Evidence thumbnail ------------------------------ */
export interface EvidenceThumbProps {
  kind: "image" | "video" | "audio" | "document";
  /** Image or poster URL. */ src?: string;
  /** Required text alternative: what the evidence shows. */ alt: string;
  title?: string;
  caption?: string;
  status?: StatusType;
  href?: string;
  onClick?: (e: any) => void;
  className?: string;
}
export function EvidenceThumb({
  kind,
  src,
  alt,
  title,
  caption,
  status,
  href,
  onClick,
  className,
}: EvidenceThumbProps) {
  const labels = useLabels();
  const icon: IconName =
    kind === "image" ? "image" : kind === "video" ? "video" : kind === "audio" ? "mic" : "file";
  const kindLabel =
    kind === "image"
      ? labels.evidenceImage
      : kind === "video"
        ? labels.evidenceVideo
        : kind === "audio"
          ? labels.evidenceAudio
          : labels.evidenceDocument;
  const Wrap: any = href ? "a" : onClick ? "button" : "div";
  return (
    <Wrap
      className={cx("poe-thumb", (href || onClick) && "is-interactive", className)}
      {...(href ? { href } : {})}
      {...(Wrap === "button" ? { type: "button" } : {})}
      onClick={onClick}
    >
      <span className={cx("poe-thumb__media", `is-${kind}`)}>
        {src ? (
          <img src={src} alt={alt} loading="lazy" />
        ) : (
          <>
            <Icon name={icon} size={28} />
            <span className="poe-sr-only">{alt}</span>
          </>
        )}
        {kind === "video" ? (
          <span className="poe-thumb__play" aria-hidden="true">
            <Icon name="play" size={16} />
          </span>
        ) : null}
        <span className="poe-thumb__kind">{kindLabel}</span>
      </span>
      {title || caption || status ? (
        <span className="poe-thumb__info">
          {title ? <span className="poe-thumb__title">{title}</span> : null}
          {caption ? <span className="poe-thumb__caption">{caption}</span> : null}
          {status ? <StatusChip type={status} size="sm" /> : null}
        </span>
      ) : null}
    </Wrap>
  );
}

/* ------------------------------ Criteria matrix ------------------------------ */
export interface MatrixCriterion {
  id: string;
  code: string;
  text: string;
  status: "covered" | "waiting" | "missing";
}
export interface MatrixUnit {
  id: string;
  title: string;
  criteria: MatrixCriterion[];
}
export interface CriteriaMatrixProps {
  units: MatrixUnit[];
  onSelect?: (unitId: string, criterion: MatrixCriterion) => void;
  className?: string;
}
export function CriteriaMatrix({ units, onSelect, className }: CriteriaMatrixProps) {
  const labels: any = useLabels();
  const [table, setTable] = useState(false);
  const id = useStableId("cm");
  const word = (s: MatrixCriterion["status"]) =>
    s === "covered"
      ? labels.statusCovered
      : s === "waiting"
        ? labels.statusWaiting
        : labels.statusMissing;
  const icon = (s: MatrixCriterion["status"]): IconName =>
    s === "covered" ? "check" : s === "waiting" ? "clock" : "alert";
  return (
    <div className={cx("poe-matrix", className)}>
      <div className="poe-matrix__bar">
        <ul className="poe-matrix__legend" role="list">
          {(["covered", "waiting", "missing"] as const).map((s) => (
            <li key={s}>
              <StatusChip type={s} size="sm" />
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="poe-link"
          aria-pressed={table}
          onClick={() => setTable((t) => !t)}
        >
          {labels.tableAlternative}
        </button>
      </div>
      {!table ? (
        <div className="poe-matrix__grid" role="group" aria-label={labels.criteriaMatrix}>
          {units.map((u) => (
            <div key={u.id} className="poe-matrix__row">
              <p className="poe-matrix__unit" id={`${id}-${u.id}`}>
                {u.title}
              </p>
              <div className="poe-matrix__cells" role="list" aria-labelledby={`${id}-${u.id}`}>
                {u.criteria.map((c) => {
                  const Comp: any = onSelect ? "button" : "div";
                  return (
                    <Comp
                      key={c.id}
                      role="listitem"
                      {...(onSelect ? { type: "button", onClick: () => onSelect(u.id, c) } : {})}
                      className={cx("poe-matrix__cell", `is-${c.status}`)}
                      aria-label={`${c.code} ${c.text}: ${word(c.status)}`}
                      title={`${c.code} ${c.text}: ${word(c.status)}`}
                    >
                      <span className="poe-matrix__code poe-tnum">{c.code}</span>
                      <Icon name={icon(c.status)} size={14} strokeWidth={2.4} />
                    </Comp>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="poe-table-wrap">
          <table className="poe-table poe-table--plain">
            <caption className="poe-sr-only">{labels.criteriaMatrix}</caption>
            <thead>
              <tr>
                <th scope="col">{labels.unit}</th>
                <th scope="col">{labels.criterion}</th>
                <th scope="col">{labels.status}</th>
              </tr>
            </thead>
            <tbody>
              {units.flatMap((u) =>
                u.criteria.map((c) => (
                  <tr key={`${u.id}-${c.id}`}>
                    <td data-label={labels.unit}>{u.title}</td>
                    <td data-label={labels.criterion}>
                      <span className="poe-tnum">{c.code}</span> {c.text}
                    </td>
                    <td data-label={labels.status}>
                      <StatusChip type={c.status} size="sm" />
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
