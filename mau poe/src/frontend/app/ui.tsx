import { Button, EmptyState, ErrorState, Skeleton, StatusChip, type StatusType } from "./design";
import { ApiError } from "./api";
import { useT } from "./i18n/i18n";
import type { Key } from "./i18n/en";
import { useNavigate } from "./router";

/** A link that stays inside the app: real href, intercepts plain left-clicks. */
export function RouteLink({
  href,
  children,
  className,
  ...rest
}: {
  href: string;
  children?: any;
  className?: string;
  [k: string]: any;
}) {
  const go = useNavigate();
  return (
    <a
      href={href}
      className={className}
      {...rest}
      onClick={(e) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey
        )
          return;
        e.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  );
}
/** Button that navigates with the router while still being a real link. */
export function GoButton({ href, ...p }: { href: string; [k: string]: any }) {
  const go = useNavigate();
  return (
    <Button
      href={href}
      onClick={(e: any) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        go(href);
      }}
      {...p}
    />
  );
}

export function LoadError({
  error,
  onRetry,
  titleKey,
}: {
  error: ApiError;
  onRetry: () => void;
  titleKey?: Key;
}) {
  const t = useT();
  const p = error.plain;
  return (
    <ErrorState
      title={
        error.offline
          ? t("error.offline_title")
          : p.title || (titleKey ? t(titleKey) : t("error.title"))
      }
      why={error.offline ? t("error.offline_why") : p.why}
      next={error.offline ? t("error.offline_next") : p.next}
      reference={p.reference || undefined}
      onRetry={onRetry}
      retryLabel={t("error.retry")}
    />
  );
}
export function PageSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton variant="block" height={96} />
      <div style={{ height: 16 }} />
      <Skeleton variant="card" />
      <div style={{ height: 16 }} />
      <Skeleton variant="card" />
    </div>
  );
}

const CHIP: Record<string, StatusType> = {
  waiting: "waiting",
  accepted: "accepted",
  returned: "returned",
  draft: "draft",
  withdrawn: "neutral",
  superseded: "neutral",
  rejected: "returned",
  expired: "neutral",
  covered: "covered",
  missing: "missing",
};
export function EvidenceChip({ status }: { status: string }) {
  const t = useT();
  return <StatusChip type={CHIP[status] ?? "neutral"} label={t(`status.${status}` as Key)} />;
}
export function CriterionChip({ status }: { status: "covered" | "waiting" | "missing" }) {
  const t = useT();
  return <StatusChip type={status} label={t(`criterion.${status}` as Key)} />;
}
export { EmptyState };
export function useGreeting(name: string | null): Key | null {
  void name;
  const h = new Date().getHours();
  return h < 12
    ? "home.greeting_morning"
    : h < 17
      ? "home.greeting_afternoon"
      : "home.greeting_evening";
}
