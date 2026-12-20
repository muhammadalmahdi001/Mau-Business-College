import {
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  EvidenceThumb,
  Icon,
  PageHeader,
  ProgressBar,
  ProgressRing,
  Skeleton,
  StatusChip,
  Timeline,
  VisuallyHidden,
  formatDate,
  formatDateTime,
  useDesign,
  type IconName,
} from "../design";
import { useResource } from "../data";
import { useI18n, useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton, RouteLink, GoButton, useGreeting } from "../ui";
import { useNavigate } from "../router";
import type { HomeModel, NextStep } from "../models";

const NEXT_ICON: Record<NextStep["kind"], IconName> = {
  fix_evidence: "refresh",
  read_feedback: "feedback",
  add_evidence: "camera",
  sign_declaration: "document-check",
  submit: "send",
};

function NextCard({ s }: { s: NextStep }) {
  const t = useT();
  const go = useNavigate();
  const p = s.params;
  const k = s.kind;
  const title =
    k === "read_feedback"
      ? p.from
        ? t("next.read_feedback.title", p)
        : t("next.read_feedback.title_anon")
      : t(`next.${k}.title` as Key, p);
  const body =
    k === "fix_evidence"
      ? p.reason
        ? p.reason
        : t("next.fix_evidence.body_none")
      : k === "read_feedback"
        ? p.about
          ? t("next.read_feedback.body", p)
          : t("next.read_feedback.body_none")
        : t(`next.${k}.body` as Key, p);
  return (
    <Card
      variant="interactive"
      href={s.route}
      onClick={(e: any) => {
        e.preventDefault();
        go(s.route);
      }}
      className="poe-next"
    >
      <span className="poe-next__icon">
        <Icon name={NEXT_ICON[k]} size={24} />
      </span>
      <span className="poe-next__text">
        <span className="poe-next__title">{title}</span>
        <span className="poe-next__body">{body}</span>
      </span>
      <span className="poe-next__action">
        {t(`next.${k}.action` as Key)}
        <Icon name="arrow-right" size={18} />
      </span>
    </Card>
  );
}

function activityText(
  t: ReturnType<typeof useT>,
  a: { kind: string; params: Record<string, any> },
) {
  if (a.kind === "feedback_given")
    return a.params.about
      ? t("activity.feedback_given_about", a.params)
      : t("activity.feedback_given", a.params);
  return t(`activity.${a.kind}` as Key, a.params);
}

export function HomePage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<HomeModel>("/home");
  const gk = useGreeting(null);
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} titleKey="home.error.title" />;
  if (!r.data) return <PageSkeleton />;
  const h = r.data;
  const hd = h.headline;
  const target = h.portfolio.targetDate;
  return (
    <div className="poe-page poe-home">
      <PageHeader
        title={h.firstName ? t(gk!, { name: h.firstName }) : t("home.greeting_plain")}
        purpose={t("home.purpose")}
        display
        primaryAction={
          <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
            {t("home.add_cta")}
          </GoButton>
        }
      />
      <section className="poe-grid poe-grid--main" aria-labelledby="home-progress">
        <Card className="poe-hero">
          <CardHeader
            title={t("home.progress.title")}
            id="home-progress"
            action={
              h.provisional ? (
                <StatusChip type="provisional" label={t("home.progress.provisional")} size="sm" />
              ) : undefined
            }
          />
          <CardBody>
            <div className="poe-hero__body">
              <ProgressRing value={hd.overallPct} size={132} label={t("home.progress.ring")}>
                <span className="poe-hero__pct">{hd.overallPct}%</span>
              </ProgressRing>
              <div className="poe-hero__text">
                <p className="poe-hero__big">
                  {t("home.progress.covered", {
                    covered: hd.coveredCriteria,
                    total: hd.totalCriteria,
                  })}
                </p>
                {hd.focusUnit ? (
                  <p className="poe-muted">
                    {t("home.progress.focus", {
                      code: hd.focusUnit.code,
                      title: hd.focusUnit.title,
                    })}
                    . {t("home.progress.focus_missing", { count: hd.focusUnit.missing })}
                  </p>
                ) : (
                  <p className="poe-muted">{t("home.progress.all_done")}</p>
                )}
                {target ? (
                  <p className="poe-muted">
                    {t("home.target", { date: formatDate(target, locale, timeZone) })}
                  </p>
                ) : null}
              </div>
            </div>
          </CardBody>
        </Card>
        <section aria-labelledby="home-next" className="poe-stack-v">
          <h2 id="home-next" className="poe-h3">
            {t("home.next.title")}
          </h2>
          {h.next.length ? (
            h.next.map((s) => <NextCard key={s.id} s={s} />)
          ) : (
            <EmptyState compact illustration="success" title={t("home.next.empty")} />
          )}
          {h.moreNext ? (
            <p className="poe-muted">
              <RouteLink href="/portfolio">{t("home.next.more", { count: h.moreNext })}</RouteLink>
            </p>
          ) : null}
        </section>
      </section>
      <section className="poe-grid poe-grid--2" aria-label={t("home.units.title")}>
        <Card>
          <CardHeader
            title={t("home.units.title")}
            action={
              <RouteLink href="/progress" className="poe-textlink">
                {t("nav.progress")}
              </RouteLink>
            }
          />
          <CardBody>
            {h.units.length ? (
              <ul className="poe-stack-v" role="list">
                {h.units.map((u) => (
                  <li key={u.id}>
                    <ProgressBar
                      label={`${u.code} ${u.title}`}
                      value={u.pct}
                      caption={t("home.units.covered", { covered: u.covered, total: u.total })}
                      aside={u.waiting ? t("home.units.waiting", { count: u.waiting }) : undefined}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="poe-muted">{t("home.next.empty")}</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("home.activity.title")} />
          <CardBody>
            {h.activity.length ? (
              <Timeline
                items={h.activity.map((a, i) => ({
                  id: String(i),
                  time: a.at,
                  title: activityText(t, a),
                  icon:
                    a.kind.includes("accepted") || a.kind.includes("verified")
                      ? "check-circle"
                      : a.kind.includes("feedback")
                        ? "feedback"
                        : a.kind.includes("returned")
                          ? "flag"
                          : "upload",
                  tone:
                    a.kind.includes("accepted") || a.kind.includes("verified")
                      ? "success"
                      : a.kind.includes("returned")
                        ? "warning"
                        : "neutral",
                }))}
              />
            ) : (
              <p className="poe-muted">{t("home.activity.empty")}</p>
            )}
          </CardBody>
        </Card>
      </section>
      <VisuallyHidden>{formatDateTime(h.asOf, locale, timeZone)}</VisuallyHidden>
    </div>
  );
}
void EvidenceThumb;
void Skeleton;
void useI18n;
