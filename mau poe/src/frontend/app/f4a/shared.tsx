import {
  Icon,
  StatusChip,
  formatDate,
  formatDateTime,
  relativeDay,
  useDesign,
  type IconName,
} from "../design";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { RouteLink } from "../ui";
import type { CriterionResult, Deadline, EventKind, LearnerEvent } from "./models";
import "./f4a.css";

type T = ReturnType<typeof useT>;

/** The icon each kind of activity uses everywhere in the learner screens. */
export const EVENT_ICON: Record<EventKind, IconName> = {
  evidence_added: "camera",
  evidence_returned: "refresh",
  evidence_withdrawn: "trash",
  feedback_given: "feedback",
  feedback_acknowledged: "check-circle",
  decision_recorded: "document-check",
  portfolio_state: "flag",
  receipt_issued: "file",
};

export const EVENT_TONE: Record<EventKind, "neutral" | "success" | "warning" | "danger" | "info"> =
  {
    evidence_added: "info",
    evidence_returned: "danger",
    evidence_withdrawn: "neutral",
    feedback_given: "warning",
    feedback_acknowledged: "success",
    decision_recorded: "success",
    portfolio_state: "info",
    receipt_issued: "neutral",
  };

const STATE_WORDS = new Set(["active", "submitted", "under_review", "returned", "verified"]);

/** Plain words for one activity item. */
export function eventText(t: T, e: LearnerEvent): string {
  const p = e.params;
  switch (e.kind) {
    case "evidence_added":
      return t("tml.ev.evidence_added", { title: p.title });
    case "evidence_withdrawn":
      return t("tml.ev.evidence_withdrawn", { title: p.title });
    case "evidence_returned":
      return t("tml.ev.evidence_returned", { title: p.title });
    case "feedback_given":
      if (p.from && p.about)
        return t("tml.ev.feedback_given_about", { from: p.from, about: p.about });
      return p.from
        ? t("tml.ev.feedback_given", { from: p.from })
        : t("tml.ev.feedback_given_anon");
    case "feedback_acknowledged":
      return p.replied ? t("tml.ev.feedback_replied") : t("tml.ev.feedback_acknowledged");
    case "decision_recorded":
      return t(
        `tml.ev.decision_${p.outcome === "competent" ? "competent" : p.outcome === "not_yet_competent" ? "not_yet" : "other"}` as Key,
        { criterion: p.criterion ?? "" },
      );
    case "portfolio_state":
      return STATE_WORDS.has(p.to)
        ? t(`tml.ev.state_${p.to}` as Key)
        : t("tml.ev.state_other", { state: p.to });
    case "receipt_issued":
      return t("tml.ev.receipt_issued", { n: p.versionNo, count: p.items });
  }
}

/** Plain words for a date that may be ahead or behind: "Due today", "3 days left", "2 days overdue". */
export function daysLeftText(t: T, daysLeft: number): string {
  if (daysLeft === 0) return t("ld.due_today");
  if (daysLeft > 0) return t("ld.days_left", { count: daysLeft });
  return t("ld.days_overdue", { count: -daysLeft });
}

export function deadlineTitle(
  t: T,
  d: { kind: Deadline["kind"]; params: Record<string, any> },
): string {
  switch (d.kind) {
    case "portfolio_due":
      return t("ld.dl.portfolio_due");
    case "task_due":
      return t("ld.dl.task_due", { title: d.params.title });
    case "review_due":
      return t("ld.dl.review_due");
  }
}

export function DeadlineRow({ d }: { d: Deadline }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  return (
    <li className={`poe-f4a-dl${d.overdue ? " is-overdue" : d.daysLeft <= 3 ? " is-soon" : ""}`}>
      <span className="poe-f4a-dl__date" aria-hidden="true">
        <span className="poe-f4a-dl__day">
          {new Intl.DateTimeFormat(locale, { day: "numeric", timeZone }).format(
            new Date(`${d.day}T12:00:00Z`),
          )}
        </span>
        <span className="poe-f4a-dl__mon">
          {new Intl.DateTimeFormat(locale, { month: "short", timeZone }).format(
            new Date(`${d.day}T12:00:00Z`),
          )}
        </span>
      </span>
      <span className="poe-f4a-dl__text">
        <RouteLink href={d.route} className="poe-f4a-dl__title">
          {deadlineTitle(t, d)}
        </RouteLink>
        <span className="poe-f4a-dl__when">
          {formatDate(`${d.day}T12:00:00Z`, locale, timeZone)} · {daysLeftText(t, d.daysLeft)}
        </span>
      </span>
      {d.overdue ? (
        <span className="poe-f4a-dl__flag">
          <Icon name="alert" size={16} />
          <span className="poe-sr-only">{t("ld.overdue_flag")}</span>
        </span>
      ) : null}
    </li>
  );
}

const RESULT_TYPE = {
  competent: "covered",
  not_yet_competent: "returned",
  not_assessed: "neutral",
} as const;
export function ResultChip({
  result,
  size = "md",
}: {
  result: CriterionResult | "in_progress";
  size?: "sm" | "md";
}) {
  const t = useT();
  const type = result === "in_progress" ? "waiting" : RESULT_TYPE[result];
  return <StatusChip type={type} size={size} label={t(`res.result.${result}` as Key)} />;
}

export function when(d: string, locale: string, tz: string, withTime = false): string {
  return withTime ? formatDateTime(d, locale, tz) : formatDate(d, locale, tz);
}

export function whenRelative(d: string, now: string, t: T, locale: string, tz: string): string {
  return relativeDay(
    d,
    now,
    { today: t("ld.today"), yesterday: t("ld.yesterday"), tomorrow: t("ld.tomorrow") },
    locale,
    tz,
  );
}
