import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { Illustration, type IllustrationName } from "./Illustrations";
import { useLabels } from "./provider";
import { useCopy } from "./hooks";
import { Button, IconButton } from "./actions";

export type Tone = "info" | "success" | "warning" | "danger";
const TONE_ICON: Record<Tone, IconName> = {
  info: "info",
  success: "check-circle",
  warning: "warning",
  danger: "alert",
};

/* ------------------------------ Inline alert and banner ------------------------------ */
export interface InlineAlertProps {
  tone?: Tone;
  title?: string;
  children?: any;
  action?: any;
  className?: string;
  /** Use for errors that appear after the user acts, so screen readers announce them. */ live?: boolean;
}
/** A message inside the page flow: what happened, why, what to do. */
export function InlineAlert({
  tone = "info",
  title,
  children,
  action,
  className,
  live,
}: InlineAlertProps) {
  return (
    <div
      className={cx("poe-alert", `poe-alert--${tone}`, className)}
      role={live ? (tone === "danger" ? "alert" : "status") : undefined}
    >
      <Icon name={TONE_ICON[tone]} size={20} className="poe-alert__icon" />
      <div className="poe-alert__main">
        {title ? <p className="poe-alert__title">{title}</p> : null}
        {children ? <div className="poe-alert__body">{children}</div> : null}
      </div>
      {action ? <div className="poe-alert__action">{action}</div> : null}
    </div>
  );
}
export interface BannerProps {
  tone?: Tone;
  children?: any;
  action?: any;
  onDismiss?: () => void;
  className?: string;
}
/** A page-level notice that sits above the content, full width. Dismissible when it is only informative. */
export function Banner({ tone = "info", children, action, onDismiss, className }: BannerProps) {
  const labels = useLabels();
  return (
    <div
      className={cx("poe-banner", `poe-banner--${tone}`, className)}
      role="region"
      aria-label={labels.notifications}
    >
      <div className="poe-banner__inner">
        <Icon name={TONE_ICON[tone]} size={20} />
        <div className="poe-banner__text">{children}</div>
        {action ? <div className="poe-banner__action">{action}</div> : null}
        {onDismiss ? (
          <IconButton
            icon="x"
            label={labels.dismiss}
            variant="tertiary"
            size="S"
            onClick={onDismiss}
          />
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------ Skeleton ------------------------------ */
export interface SkeletonProps {
  variant?: "text" | "block" | "card" | "table" | "circle";
  lines?: number;
  rows?: number;
  width?: number | string;
  height?: number | string;
  className?: string;
}
export function Skeleton({
  variant = "text",
  lines = 3,
  rows = 5,
  width,
  height,
  className,
}: SkeletonProps) {
  const labels = useLabels();
  const body =
    variant === "text" ? (
      Array.from({ length: lines }, (_, i) => (
        <span
          key={i}
          className="poe-skel poe-skel--line"
          style={{ width: i === lines - 1 && lines > 1 ? "62%" : "100%" }}
        />
      ))
    ) : variant === "card" ? (
      <div className="poe-skel-card">
        <span className="poe-skel poe-skel--line" style={{ width: "40%" }} />
        <span className="poe-skel poe-skel--line" />
        <span className="poe-skel poe-skel--line" style={{ width: "75%" }} />
        <span className="poe-skel poe-skel--block" style={{ height: 12, marginTop: 12 }} />
      </div>
    ) : variant === "table" ? (
      Array.from({ length: rows }, (_, i) => (
        <div key={i} className="poe-skel-row">
          <span className="poe-skel poe-skel--line" style={{ width: "28%" }} />
          <span className="poe-skel poe-skel--line" style={{ width: "18%" }} />
          <span className="poe-skel poe-skel--line" style={{ width: "14%" }} />
          <span className="poe-skel poe-skel--line" style={{ width: "10%" }} />
        </div>
      ))
    ) : variant === "circle" ? (
      <span
        className="poe-skel poe-skel--circle"
        style={{ width: width ?? 40, height: height ?? width ?? 40 }}
      />
    ) : (
      <span
        className="poe-skel poe-skel--block"
        style={{ width: width ?? "100%", height: height ?? 80 }}
      />
    );
  return (
    <div
      className={cx("poe-skeleton", `poe-skeleton--${variant}`, className)}
      role="status"
      aria-busy="true"
    >
      <span className="poe-sr-only">{labels.loading}</span>
      <div aria-hidden="true">{body}</div>
    </div>
  );
}

/* ------------------------------ Empty and error states ------------------------------ */
export interface EmptyStateProps {
  illustration?: IllustrationName;
  title: string;
  description?: string;
  /** One primary Button. */ action?: any;
  secondaryAction?: any;
  level?: 2 | 3;
  compact?: boolean;
  className?: string;
}
export function EmptyState({
  illustration = "workshop",
  title,
  description,
  action,
  secondaryAction,
  level = 2,
  compact,
  className,
}: EmptyStateProps) {
  const H: any = `h${level}`;
  return (
    <div className={cx("poe-empty", compact && "is-compact", className)}>
      <Illustration name={illustration} size={compact ? 112 : 160} />
      <H className="poe-empty__title">{title}</H>
      {description ? <p className="poe-empty__desc">{description}</p> : null}
      {action || secondaryAction ? (
        <div className="poe-empty__actions">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
export interface ErrorStateProps {
  /** What happened, in plain words. */ title: string;
  /** Why it happened, if known. */ why?: string;
  /** What to do next. */ next?: string;
  onRetry?: () => void;
  retryLabel?: string;
  /** A short support reference (shown small and copyable). */ reference?: string;
  level?: 2 | 3;
  compact?: boolean;
  className?: string;
  extra?: any;
}
export function ErrorState({
  title,
  why,
  next,
  onRetry,
  retryLabel,
  reference,
  level = 2,
  compact,
  className,
  extra,
}: ErrorStateProps) {
  const labels = useLabels();
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  const H: any = `h${level}`;
  return (
    <div className={cx("poe-empty", "poe-error", compact && "is-compact", className)} role="alert">
      <span className="poe-error__icon">
        <Icon name="alert" size={28} />
      </span>
      <H className="poe-empty__title">{title}</H>
      {why ? <p className="poe-empty__desc">{why}</p> : null}
      {next ? <p className="poe-empty__desc">{next}</p> : null}
      <div className="poe-empty__actions">
        {onRetry ? (
          <Button variant="primary" leadingIcon="refresh" onClick={onRetry}>
            {retryLabel ?? labels.retry}
          </Button>
        ) : null}
        {extra}
      </div>
      {reference ? (
        <p className="poe-error__ref">
          <span>
            {labels.reference}: <code className="poe-tnum">{reference}</code>
          </span>
          <Button
            variant="tertiary"
            size="S"
            leadingIcon="copy"
            onClick={async () => {
              if (await copy(reference)) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }
            }}
          >
            {copied ? labels.referenceCopied : labels.copyReference}
          </Button>
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------ Sync status ------------------------------ */
export interface SyncStatusProps {
  state: "online" | "offline" | "syncing" | "synced" | "failed";
  /** Items waiting to be sent. */ pending?: number;
  className?: string;
}
/** Always-visible connection and sending state for evidence capture. */
export function SyncStatus({ state, pending = 0, className }: SyncStatusProps) {
  const labels = useLabels();
  const map = {
    online: ["check-circle", "success", labels.online],
    offline: ["wifi-off", "warning", labels.offline],
    syncing: ["cloud-upload", "info", labels.syncing],
    synced: ["check-circle", "success", labels.synced],
    failed: ["alert", "danger", labels.syncFailed],
  } as const;
  const [icon, tone, text] = map[state];
  return (
    <span className={cx("poe-chip", `poe-chip--${tone}`, "poe-sync", className)} role="status">
      <Icon name={icon} size={14} strokeWidth={2.2} />
      <span>
        {text}
        {pending > 0 ? (
          <span className="poe-tnum">
            {" "}
            · {pending} {labels.waitingToSend}
          </span>
        ) : null}
      </span>
    </span>
  );
}
export const OfflineIndicator = SyncStatus;

/* ------------------------------ Toasts ------------------------------ */
export interface ToastOptions {
  title: string;
  message?: string;
  tone?: Tone;
  actionLabel?: string;
  onAction?: () => void;
  /** ms; 0 keeps it until dismissed. Default 5000 (8000 for danger). */ duration?: number;
}
interface ToastItem extends ToastOptions {
  id: number;
}
interface ToastApi {
  toast: (t: ToastOptions) => number;
  dismiss: (id: number) => void;
}
const ToastCtx = createContext<ToastApi>({ toast: () => 0, dismiss: () => undefined });
export function useToast(): ToastApi {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children?: any }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: ToastOptions) => {
    const id = next.current++;
    setItems((l) => [...l.slice(-3), { ...t, id }]);
    return id;
  }, []);
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      {typeof document !== "undefined"
        ? createPortal(
            <div className="poe-toasts" role="status" aria-live="polite" aria-atomic="false">
              {items.map((t) => (
                <ToastView key={t.id} item={t} onDismiss={() => dismiss(t.id)} />
              ))}
            </div>,
            document.body,
          )
        : null}
    </ToastCtx.Provider>
  );
}
function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const labels = useLabels();
  const tone = item.tone ?? "info";
  const total = item.duration ?? (tone === "danger" ? 8000 : 5000);
  const [paused, setPaused] = useState(false);
  const left = useRef(total);
  const started = useRef(0);
  useEffect(() => {
    if (!total || paused) return;
    started.current = Date.now();
    const t = window.setTimeout(onDismiss, left.current);
    return () => {
      window.clearTimeout(t);
      left.current = Math.max(500, left.current - (Date.now() - started.current));
    };
  }, [paused, total]);
  return (
    <div
      className={cx("poe-toast", `poe-toast--${tone}`)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <Icon name={TONE_ICON[tone]} size={20} className="poe-toast__icon" />
      <div className="poe-toast__main">
        <p className="poe-toast__title">{item.title}</p>
        {item.message ? <p className="poe-toast__msg">{item.message}</p> : null}
      </div>
      {item.actionLabel ? (
        <Button
          variant="tertiary"
          size="S"
          onClick={() => {
            item.onAction?.();
            onDismiss();
          }}
        >
          {item.actionLabel}
        </Button>
      ) : null}
      <IconButton icon="x" label={labels.dismiss} variant="tertiary" size="S" onClick={onDismiss} />
    </div>
  );
}
