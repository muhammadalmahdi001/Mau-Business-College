import {
  Avatar,
  Card,
  CardBody,
  CardHeader,
  Icon,
  PageHeader,
  ProgressBar,
  ProgressRing,
  StatusChip,
  Timeline,
  formatDate,
  useDesign,
  type IconName,
  type TimelineItem,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { GoButton, LoadError, PageSkeleton, RouteLink, useGreeting } from "../ui";
import {
  ActivityGrid,
  BulletBar,
  ColumnChart,
  DashGrid,
  FactList,
  MetricTile,
  QuickLinks,
  RadarChart,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { DashboardModel } from "./models";
import { DeadlineRow, EVENT_ICON, ResultChip, eventText, when, whenRelative } from "./shared";

const NEXT_ICON: Record<string, IconName> = {
  fix_evidence: "refresh",
  read_feedback: "feedback",
  add_evidence: "camera",
  sign_declaration: "document-check",
  submit: "send",
};

/** The learner's home: where the portfolio stands, what moved, what is due and what to do next. */
export function LearnerDashboardPage() {
  const t = useT();
  const greeting = useGreeting(null);
  const r = useResource<DashboardModel>("/learner/dashboard");
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} titleKey="home.error.title" />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  return (
    <div className="poe-page poe-f4a">
      <PageHeader
        title={d.firstName ? t(greeting!, { name: d.firstName }) : t("home.greeting_plain")}
        purpose={t("ld.purpose")}
        display
        primaryAction={
          <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
            {t("home.add_cta")}
          </GoButton>
        }
      />
      <Hero d={d} />
      <Tiles d={d} />
      <DashGrid>
        <NextSteps d={d} />
        <Deadlines d={d} />
        <TrendCard d={d} />
        <RadarCard d={d} />
        <ActivityCard d={d} />
        <MixCard d={d} />
        <FeedbackCard d={d} />
        <ResultsCard d={d} />
        <GoalCard d={d} />
        <AchievementsCard d={d} />
        <RecentCard d={d} />
        <PeopleCard d={d} />
      </DashGrid>
      <Links d={d} />
    </div>
  );
}

/* ------------------------------------------------------------------ hero */

function Hero({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const c = d.coverage;
  const plan = c.plannedPct;
  const behind = plan !== null && c.pct + 10 < plan;
  const ahead = plan !== null && c.pct >= plan;
  return (
    <Card className="poe-f4a-hero">
      <div className="poe-f4a-hero__ring">
        <ProgressRing value={c.pct} size={132} label={t("ld.hero.ring_label", { pct: c.pct })} />
      </div>
      <div className="poe-f4a-hero__body">
        <div className="poe-f4a-hero__chips">
          {d.provisional ? (
            <StatusChip type="provisional" label={t("home.progress.provisional")} size="sm" />
          ) : (
            <StatusChip type="accepted" label={t("ld.hero.verified")} size="sm" />
          )}
          <StatusChip
            type={d.portfolio.inReview ? "waiting" : "info"}
            label={t(`ld.state.${d.portfolio.state}` as Key)}
            size="sm"
          />
        </div>
        <h2 className="poe-f4a-hero__title">
          {t("ld.hero.title", { covered: c.covered, total: c.total })}
        </h2>
        <p className="poe-muted">
          {plan === null
            ? t("ld.hero.no_plan")
            : behind
              ? t("ld.hero.behind", { plan })
              : ahead
                ? t("ld.hero.ahead", { plan })
                : t("ld.hero.close", { plan })}
        </p>
        {plan !== null ? (
          <BulletBar
            label={t("ld.hero.vs_plan")}
            value={c.pct}
            target={plan}
            tone={behind ? "warning" : "success"}
            caption={
              d.portfolio.targetDate
                ? t("ld.hero.target_date", {
                    date: formatDate(d.portfolio.targetDate, locale, timeZone),
                  })
                : undefined
            }
          />
        ) : (
          <ProgressBar
            value={c.pct}
            label={t("ld.hero.coverage")}
            caption={t("ld.hero.counts", {
              covered: c.covered,
              waiting: c.waiting,
              missing: c.missing,
            })}
          />
        )}
        <div className="poe-f4a-hero__actions">
          {d.readiness.ready ? (
            <GoButton href="/portfolio/submit" variant="primary" leadingIcon="send">
              {t("next.submit.action")}
            </GoButton>
          ) : (
            <GoButton href="/progress" variant="secondary" leadingIcon="chart-bars">
              {t("ld.hero.see_progress")}
            </GoButton>
          )}
          <span className="poe-muted poe-f4a-hero__hint">
            {d.readiness.ready
              ? t("ld.hero.ready")
              : t("ld.hero.blockers", { count: d.readiness.blockers.length })}
          </span>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ tiles */

function Tiles({ d }: { d: DashboardModel }) {
  const t = useT();
  const m = d.momentum;
  const weekChange = m.addedLast7 - m.addedPrev7;
  return (
    <TileRow className="is-5">
      <MetricTile
        label={t("ld.tile.coverage")}
        value={`${d.coverage.pct}%`}
        icon="chart-bars"
        tone="brand"
        meter={d.coverage.pct}
        delta={{
          change: d.coverage.delta.change,
          suffix: "%",
          label: t("ld.tile.coverage_delta", { change: d.coverage.delta.change }),
        }}
        caption={t("ld.tile.vs_last_week")}
        href="/progress"
      />
      <MetricTile
        label={t("ld.tile.added")}
        value={m.addedLast7}
        icon="camera"
        delta={{ change: weekChange, label: t("ld.tile.added_delta", { change: weekChange }) }}
        spark={{ points: m.last14, title: t("ld.tile.added_spark") }}
        caption={t("ld.tile.last_7")}
        href="/portfolio"
      />
      <MetricTile
        label={t("ld.tile.streak")}
        value={t("ld.tile.streak_value", { count: m.streak.current })}
        icon="star"
        tone={m.streak.current >= 3 ? "success" : "neutral"}
        caption={t("ld.tile.streak_best", { count: m.streak.longest })}
        href="/achievements"
      />
      <MetricTile
        label={t("ld.tile.feedback")}
        value={d.feedbackUnread}
        icon="feedback"
        tone={d.feedbackUnread ? "warning" : "neutral"}
        caption={d.feedbackUnread ? t("ld.tile.feedback_unread") : t("ld.tile.feedback_none")}
        href="/feedback"
      />
      <MetricTile
        label={t("ld.tile.deadlines")}
        value={d.deadlines.length}
        icon="calendar"
        tone={d.overdue ? "danger" : "neutral"}
        caption={d.overdue ? t("ld.tile.overdue", { count: d.overdue }) : t("ld.tile.on_time")}
        href="/calendar"
      />
    </TileRow>
  );
}

/* ------------------------------------------------------------------ next steps and deadlines */

function nextText(
  t: ReturnType<typeof useT>,
  s: DashboardModel["next"][number],
): { title: string; body: string } {
  const p = s.params;
  const k = s.kind;
  if (k === "read_feedback") {
    return {
      title: p.from ? t("next.read_feedback.title", p) : t("next.read_feedback.title_anon"),
      body: p.about ? t("next.read_feedback.body", p) : t("next.read_feedback.body_none"),
    };
  }
  if (k === "fix_evidence")
    return {
      title: t("next.fix_evidence.title", p),
      body: p.reason ? String(p.reason) : t("next.fix_evidence.body_none"),
    };
  return { title: t(`next.${k}.title` as Key, p), body: t(`next.${k}.body` as Key, p) };
}

function NextSteps({ d }: { d: DashboardModel }) {
  const t = useT();
  const go = useNavigate();
  return (
    <Widget
      title={t("ld.next.title")}
      span={2}
      id="ld-next"
      empty={
        d.next.length
          ? null
          : { title: t("ld.next.empty_title"), description: t("ld.next.empty_body") }
      }
      footer={
        d.moreNext ? (
          <span className="poe-muted">{t("ld.next.more", { count: d.moreNext })}</span>
        ) : undefined
      }
    >
      <ul className="poe-f4a-next" role="list">
        {d.next.map((s) => {
          const x = nextText(t, s);
          return (
            <li key={s.id}>
              <a
                className="poe-f4a-next__row"
                href={s.route}
                onClick={(e) => {
                  e.preventDefault();
                  go(s.route);
                }}
              >
                <span className="poe-f4a-next__icon">
                  <Icon name={NEXT_ICON[s.kind] ?? "arrow-right"} size={20} />
                </span>
                <span className="poe-f4a-next__text">
                  <span className="poe-f4a-next__title">{x.title}</span>
                  <span className="poe-f4a-next__body">{x.body}</span>
                </span>
                <span className="poe-f4a-next__go">
                  {t(`next.${s.kind}.action` as Key)}
                  <Icon name="arrow-right" size={16} />
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </Widget>
  );
}

function Deadlines({ d }: { d: DashboardModel }) {
  const t = useT();
  return (
    <Widget
      title={t("ld.deadlines.title")}
      id="ld-deadlines"
      action={
        <RouteLink href="/calendar" className="poe-textlink">
          {t("ld.deadlines.all")}
        </RouteLink>
      }
      empty={
        d.deadlines.length
          ? null
          : { title: t("ld.deadlines.empty_title"), description: t("ld.deadlines.empty_body") }
      }
      span={1}
    >
      <ul className="poe-f4a-dls" role="list">
        {d.deadlines.map((x) => (
          <DeadlineRow key={x.id} d={x} />
        ))}
      </ul>
    </Widget>
  );
}

/* ------------------------------------------------------------------ charts */

function TrendCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const data = d.coverage.series.map((p) => ({
    label: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone }).format(
      new Date(`${p.x}T12:00:00Z`),
    ),
    value: p.y,
  }));
  const flat = data.every((x) => x.value === 0);
  return (
    <Widget
      title={t("ld.trend.title")}
      kicker={t("ld.trend.kicker")}
      span={2}
      id="ld-trend"
      empty={
        flat ? { title: t("ld.trend.empty_title"), description: t("ld.trend.empty_body") } : null
      }
    >
      <ColumnChart
        data={data}
        title={t("ld.trend.chart")}
        valueLabel={t("ld.trend.series")}
        unit="%"
        height={170}
      />
    </Widget>
  );
}

function RadarCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const axes = d.radar.map((u) => ({ label: u.code, value: u.pct, target: u.target ?? undefined }));
  return (
    <Widget
      title={t("ld.radar.title")}
      kicker={t("ld.radar.kicker")}
      span={2}
      id="ld-radar"
      empty={d.radar.length ? null : { title: t("ld.radar.empty") }}
    >
      {d.radar.length >= 3 ? (
        <RadarChart
          axes={axes}
          title={t("ld.radar.chart")}
          valueLabel={t("ld.radar.value")}
          targetLabel={d.radar.some((u) => u.target !== null) ? t("ld.radar.target") : undefined}
        />
      ) : (
        <div className="poe-stack-v poe-stack-v--sm">
          {d.radar.map((u) => (
            <ProgressBar
              key={u.id}
              label={`${u.code} · ${u.title}`}
              value={u.pct}
              caption={t("ld.radar.unit_counts", { covered: u.covered, total: u.total })}
            />
          ))}
        </div>
      )}
    </Widget>
  );
}

function ActivityCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const today = d.asOf.slice(0, 10);
  const wd = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, 0, 5 + i)),
    ),
  );
  return (
    <Widget
      title={t("ld.activity.title")}
      kicker={t("ld.activity.kicker", { days: d.momentum.activeDays30 })}
      span={2}
      id="ld-activity"
    >
      <ActivityGrid
        days={d.momentum.perDay}
        end={today}
        weeks={16}
        title={t("ld.activity.chart")}
        cellLabel={(day, n) =>
          t("ld.activity.cell", {
            count: n,
            date: formatDate(`${day}T12:00:00Z`, locale, timeZone),
          })
        }
        weekdayLabels={wd}
        lessLabel={t("ld.activity.less")}
        moreLabel={t("ld.activity.more")}
      />
    </Widget>
  );
}

function MixCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const s = d.mix.byStatus;
  return (
    <Widget
      title={t("ld.mix.title")}
      span={1}
      id="ld-mix"
      empty={
        d.mix.total ? null : { title: t("ld.mix.empty_title"), description: t("ld.mix.empty_body") }
      }
    >
      <SegmentedDonut
        title={t("ld.mix.chart")}
        centre={d.mix.total}
        centreCaption={t("ld.mix.caption")}
        parts={[
          { label: t("status.accepted"), value: s.accepted, tone: "success" },
          { label: t("status.waiting"), value: s.waiting, tone: "warning" },
          { label: t("status.returned"), value: s.returned, tone: "danger" },
          { label: t("status.draft"), value: s.draft, tone: "neutral" },
        ]}
      />
      <FactList
        items={d.mix.byKind
          .filter((k) => k.count > 0)
          .map((k) => ({ label: t(`ld.kind.${k.kind}` as Key), value: k.count }))}
      />
    </Widget>
  );
}

/* ------------------------------------------------------------------ feedback and results */

function FeedbackCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  return (
    <Widget
      title={t("ld.feedback.title")}
      span={2}
      id="ld-feedback"
      action={
        <RouteLink href="/feedback" className="poe-textlink">
          {t("ld.feedback.all")}
        </RouteLink>
      }
      empty={
        d.feedback.length || d.returned.length
          ? null
          : { title: t("ld.feedback.empty_title"), description: t("ld.feedback.empty_body") }
      }
    >
      <ul className="poe-f4a-fb" role="list">
        {d.returned.map((e) => (
          <li key={e.id} className="poe-f4a-fb__row is-returned">
            <Icon name="refresh" size={18} />
            <span>
              <strong>{t("ld.feedback.returned", { title: e.title })}</strong>
              <span className="poe-f4a-fb__text">
                {e.reason ?? t("next.fix_evidence.body_none")}
              </span>
            </span>
            <GoButton href={`/evidence/new?fix=${e.id}`} variant="tertiary" size="S">
              {t("next.fix_evidence.action")}
            </GoButton>
          </li>
        ))}
        {d.feedback.map((f) => (
          <li key={f.id} className="poe-f4a-fb__row">
            <Avatar name={f.from ?? "?"} size={32} />
            <span>
              <strong>
                {f.from ? t("ld.feedback.from", { name: f.from }) : t("ld.feedback.from_anon")}
              </strong>
              <span className="poe-f4a-fb__meta">
                {formatDate(f.at, locale, timeZone)}
                {f.about ? ` · ${f.about}` : ""}
              </span>
              <span className="poe-f4a-fb__text">{f.text}</span>
              <span className="poe-f4a-fb__next">
                <Icon name="arrow-right" size={14} />
                {f.nextStep}
              </span>
            </span>
            <GoButton href={`/feedback#${f.id}`} variant="tertiary" size="S">
              {t("ld.feedback.open")}
            </GoButton>
          </li>
        ))}
      </ul>
    </Widget>
  );
}

function ResultsCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  return (
    <Widget
      title={t("ld.results.title")}
      kicker={d.provisional ? t("ld.results.provisional") : undefined}
      span={1}
      id="ld-results"
      action={
        <RouteLink href="/results" className="poe-textlink">
          {t("ld.results.all")}
        </RouteLink>
      }
      empty={
        d.results.length
          ? null
          : { title: t("ld.results.empty_title"), description: t("ld.results.empty_body") }
      }
    >
      <ul className="poe-f4a-res" role="list">
        {d.results.map((r) => (
          <li key={r.id}>
            <span className="poe-f4a-res__crit">
              {r.criterion
                ? `${r.criterion.code} · ${r.criterion.text}`
                : t("ld.results.unit_level")}
            </span>
            <span className="poe-f4a-res__meta">
              <ResultChip
                result={
                  r.outcome === "competent"
                    ? "competent"
                    : r.outcome === "not_yet_competent"
                      ? "not_yet_competent"
                      : "not_assessed"
                }
                size="sm"
              />
              <span className="poe-muted">{formatDate(r.at, locale, timeZone)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Widget>
  );
}

/* ------------------------------------------------------------------ goal, achievements, recent, people */

function GoalCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const g = d.goal;
  return (
    <Widget
      title={t("ld.goal.title")}
      span={1}
      id="ld-goal"
      action={
        <RouteLink href="/goals" className="poe-textlink">
          {g.perWeek ? t("ld.goal.change") : t("ld.goal.set")}
        </RouteLink>
      }
    >
      {g.perWeek ? (
        <div className="poe-stack-v poe-stack-v--sm">
          <ProgressBar
            value={g.thisWeek.pct ?? 0}
            label={t("ld.goal.this_week", { count: g.thisWeek.count, target: g.perWeek })}
            caption={
              g.thisWeek.remaining
                ? t("ld.goal.remaining", { count: g.thisWeek.remaining, days: g.thisWeek.daysLeft })
                : t("ld.goal.met")
            }
            tone={g.thisWeek.onTrack === false ? "accent" : "brand"}
          />
          <p className="poe-muted">
            {g.streakWeeks ? t("ld.goal.streak", { count: g.streakWeeks }) : t("ld.goal.no_streak")}
          </p>
        </div>
      ) : (
        <p className="poe-muted">{t("ld.goal.none")}</p>
      )}
    </Widget>
  );
}

function AchievementsCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const a = d.achievements;
  return (
    <Widget
      title={t("ld.ach.title")}
      kicker={t("ld.ach.count", { earned: a.earned, total: a.total })}
      span={2}
      id="ld-ach"
      action={
        <RouteLink href="/achievements" className="poe-textlink">
          {t("ld.ach.all")}
        </RouteLink>
      }
    >
      <div className="poe-f4a-ach">
        {a.latest.map((b) => (
          <div key={b.id} className="poe-f4a-badge is-earned">
            <span className="poe-f4a-badge__icon">
              <Icon name="award" size={22} />
            </span>
            <span>
              <strong>{t(`${b.rule}.title` as Key)}</strong>
              <span className="poe-muted">{t("ach.earned_on", { date: b.earnedOn ?? "" })}</span>
            </span>
          </div>
        ))}
        {a.nearest.map((b) => (
          <div key={b.id} className="poe-f4a-badge">
            <span className="poe-f4a-badge__icon">
              <Icon name="target" size={22} />
            </span>
            <span className="poe-f4a-badge__t">
              <strong>{t(`${b.rule}.title` as Key)}</strong>
              <ProgressBar
                value={(b.current / b.target) * 100}
                showValue={false}
                ariaLabel={t(`${b.rule}.title` as Key)}
                caption={t("ach.progress", { current: b.current, target: b.target })}
              />
            </span>
          </div>
        ))}
        {!a.latest.length && !a.nearest.length ? (
          <p className="poe-muted">{t("ld.ach.empty")}</p>
        ) : null}
      </div>
    </Widget>
  );
}

function RecentCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const items: TimelineItem[] = d.recent.map((e) => ({
    id: e.id,
    time: e.at,
    title: eventText(t, e),
    icon: EVENT_ICON[e.kind],
    tone:
      e.kind === "evidence_returned"
        ? "danger"
        : e.kind === "decision_recorded" || e.kind === "feedback_acknowledged"
          ? "success"
          : "neutral",
  }));
  return (
    <Widget
      title={t("ld.recent.title")}
      span={2}
      id="ld-recent"
      action={
        <RouteLink href="/timeline" className="poe-textlink">
          {t("ld.recent.all")}
        </RouteLink>
      }
      empty={
        items.length
          ? null
          : { title: t("ld.recent.empty_title"), description: t("ld.recent.empty_body") }
      }
    >
      <Timeline items={items} label={t("ld.recent.title")} />
      <span className="poe-sr-only">{whenRelative(d.asOf, d.asOf, t, locale, timeZone)}</span>
    </Widget>
  );
}

function PeopleCard({ d }: { d: DashboardModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const p = d.people;
  return (
    <Widget title={t("ld.people.title")} span={1} id="ld-people">
      <FactList
        items={[
          { label: t("ld.people.assessor"), value: p.assessor ?? t("ld.people.not_assigned") },
          { label: t("ld.people.trainer"), value: p.trainer ?? t("ld.people.not_assigned") },
          { label: t("ld.people.started"), value: when(d.portfolio.createdAt, locale, timeZone) },
          {
            label: t("ld.people.target"),
            value: d.portfolio.targetDate
              ? when(d.portfolio.targetDate, locale, timeZone)
              : t("ld.people.no_target"),
          },
        ]}
      />
    </Widget>
  );
}

function Links({ d }: { d: DashboardModel }) {
  const t = useT();
  const go = useNavigate();
  const item = (id: string, icon: IconName, href: string, count?: number) => ({
    id,
    icon,
    href,
    label: t(`ld.link.${id}` as Key),
    hint: t(`ld.link.${id}_hint` as Key),
    count,
    onClick: (e: any) => {
      e.preventDefault();
      go(href);
    },
  });
  return (
    <Card>
      <CardHeader title={t("ld.links.title")} />
      <CardBody>
        <QuickLinks
          items={[
            item("add", "camera", "/evidence/new"),
            item("skills", "chart-bars", "/skills"),
            item("calendar", "calendar", "/calendar", d.overdue || undefined),
            item("results", "document-check", "/results"),
            item("workplace", "briefcase", "/workplace"),
            item("timeline", "history", "/timeline"),
          ]}
        />
      </CardBody>
    </Card>
  );
}
