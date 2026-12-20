import { useMemo, useState } from "react";
import {
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  PageHeader,
  formatDate,
  useDesign,
  type IconName,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import {
  MonthCalendar,
  RangeSwitch,
  TileRow,
  MetricTile,
  type CalendarMark as UiMark,
} from "../dash/widgets";
import type { CalendarMark, CalendarModel } from "./models";
import { daysLeftText } from "./shared";

type Filter = "all" | "due" | "done";

const KIND_ICON: Record<CalendarMark["kind"], IconName> = {
  portfolio_due: "flag",
  task_due: "clipboard-check",
  review_due: "clock",
  evidence_added: "camera",
  feedback_given: "feedback",
  decision_recorded: "document-check",
  portfolio_state: "send",
};

function markText(t: ReturnType<typeof useT>, m: CalendarMark): string {
  const p = m.params;
  switch (m.kind) {
    case "portfolio_due":
      return t("ld.dl.portfolio_due");
    case "task_due":
      return t("ld.dl.task_due", { title: p.title });
    case "review_due":
      return t("ld.dl.review_due");
    case "evidence_added":
      return t("cal.mark.evidence_added", { title: p.title });
    case "feedback_given":
      return p.from ? t("cal.mark.feedback_from", { from: p.from }) : t("cal.mark.feedback");
    case "decision_recorded":
      return t("cal.mark.decision", { criterion: p.criterion ?? "" });
    case "portfolio_state":
      return t("cal.mark.state", { state: t(`ld.state.${p.to}` as Key) });
  }
}

/** A month at a time: what is due ahead, and what happened. Click a day to read it. */
export function CalendarPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const go = useNavigate();
  const [month, setMonth] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const r = useResource<CalendarModel>(`/learner/calendar${month ? `?month=${month}` : ""}`);
  const d = r.data;

  const marks = useMemo(
    () => (d ? d.marks.filter((m) => filter === "all" || m.type === filter) : []),
    [d, filter],
  );
  const ui: UiMark[] = useMemo(
    () =>
      marks.map((m) => ({
        day: m.day,
        label: markText(t, m),
        tone: m.type === "due" ? (m.overdue ? "danger" : "warning") : "success",
      })),
    [marks, t],
  );
  const weekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
          new Date(Date.UTC(2026, 0, 5 + i)),
        ),
      ),
    [locale],
  );

  if (r.error && !d) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!d) return <PageSkeleton />;

  const day = selected ?? (d.today.slice(0, 7) === d.month ? d.today : null);
  const dayMarks = day ? marks.filter((m) => m.day === day) : [];

  return (
    <div className="poe-page poe-f4a">
      <PageHeader title={t("cal.title")} purpose={t("cal.purpose")} />
      <TileRow>
        <MetricTile
          label={t("cal.tile.due")}
          value={d.counts.due}
          icon="calendar"
          tone={d.counts.due ? "warning" : "neutral"}
          caption={t("cal.tile.due_caption")}
        />
        <MetricTile
          label={t("cal.tile.overdue")}
          value={d.counts.overdue}
          icon="alert"
          tone={d.counts.overdue ? "danger" : "success"}
          caption={d.counts.overdue ? t("cal.tile.overdue_caption") : t("cal.tile.overdue_none")}
        />
        <MetricTile
          label={t("cal.tile.done")}
          value={d.counts.done}
          icon="check-circle"
          tone="success"
          caption={t("cal.tile.done_caption")}
        />
        <MetricTile
          label={t("cal.tile.busiest")}
          value={d.busiestDay ? formatDate(`${d.busiestDay.day}T12:00:00Z`, locale, timeZone) : "–"}
          icon="star"
          caption={
            d.busiestDay
              ? t("cal.tile.busiest_caption", { count: d.busiestDay.count })
              : t("cal.tile.busiest_none")
          }
        />
      </TileRow>

      <div className="poe-grid poe-grid--main">
        <Card>
          <CardHeader
            title={t("cal.month")}
            action={
              <RangeSwitch<Filter>
                value={filter}
                onChange={setFilter}
                label={t("cal.filter")}
                options={[
                  { id: "all", label: t("cal.filter.all") },
                  { id: "due", label: t("cal.filter.due") },
                  { id: "done", label: t("cal.filter.done") },
                ]}
              />
            }
          />
          <CardBody>
            <MonthCalendar
              month={`${d.month}-01`}
              marks={ui}
              today={d.today}
              weekdayLabels={weekdays}
              title={t("cal.title")}
              prevLabel={t("cal.prev")}
              nextLabel={t("cal.next")}
              onPrev={() => {
                setMonth(d.prevMonth);
                setSelected(null);
              }}
              onNext={() => {
                setMonth(d.nextMonth);
                setSelected(null);
              }}
              selected={day}
              onSelect={setSelected}
            />
            <ul className="poe-chart__legend poe-f4a-cal__legend" role="list">
              <li>
                <span className="poe-chart__swatch is-warning" aria-hidden="true" />
                {t("cal.legend.due")}
              </li>
              <li>
                <span className="poe-chart__swatch is-danger" aria-hidden="true" />
                {t("cal.legend.overdue")}
              </li>
              <li>
                <span className="poe-chart__swatch is-success" aria-hidden="true" />
                {t("cal.legend.done")}
              </li>
            </ul>
          </CardBody>
        </Card>

        <div className="poe-stack-v">
          <Card>
            <CardHeader
              title={day ? formatDate(`${day}T12:00:00Z`, locale, timeZone) : t("cal.pick_day")}
            />
            <CardBody>
              {!day ? (
                <p className="poe-muted">{t("cal.pick_hint")}</p>
              ) : dayMarks.length === 0 ? (
                <p className="poe-muted">{t("cal.day_empty")}</p>
              ) : (
                <ul className="poe-f4a-agenda" role="list">
                  {dayMarks.map((m) => (
                    <li key={m.id}>
                      <a
                        href={m.route ?? "#"}
                        className={`poe-f4a-agenda__row${m.type === "due" ? " is-due" : ""}${m.overdue ? " is-overdue" : ""}`}
                        onClick={(e) => {
                          e.preventDefault();
                          if (m.route) go(m.route);
                        }}
                      >
                        <Icon name={KIND_ICON[m.kind]} size={18} />
                        <span>{markText(t, m)}</span>
                        <span className="poe-muted">
                          {m.type === "due"
                            ? m.overdue
                              ? t("cal.overdue")
                              : t("cal.due")
                            : t("cal.done")}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("cal.upcoming")} kicker={t("cal.upcoming_kicker")} />
            <CardBody>
              {d.upcoming.length === 0 ? (
                <EmptyState
                  compact
                  illustration="success"
                  title={t("cal.upcoming_empty")}
                  level={3}
                />
              ) : (
                <ul className="poe-f4a-agenda" role="list">
                  {d.upcoming.map((u) => (
                    <li key={u.id}>
                      <a
                        href={u.route}
                        className="poe-f4a-agenda__row is-due"
                        onClick={(e) => {
                          e.preventDefault();
                          go(u.route);
                        }}
                      >
                        <Icon name={KIND_ICON[u.kind]} size={18} />
                        <span>
                          {markText(t, { ...(u as any), type: "due", id: u.id, route: u.route })}
                          <span className="poe-f4a-agenda__sub">
                            {formatDate(`${u.day}T12:00:00Z`, locale, timeZone)} ·{" "}
                            {daysLeftText(t, u.daysLeft)}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
