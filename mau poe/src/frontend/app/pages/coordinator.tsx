import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DataTable,
  PageHeader,
  SideSheet,
  StatusChip,
  TextField,
  useToast,
  type Column,
} from "../design";
import { get } from "../api";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { PersonCell, Pills, csvCell, downloadText, useAgo, useFmtDate } from "../staff-ui";
import { HandoverDialog } from "./queue";
import type { AssessorsModel, LearnersModel, OverviewModel } from "../staff-models";

const Kpi = ({ label, value, chip }: { label: string; value: string | number; chip: any }) => (
  <div className="poe-kpi">
    <span className="poe-kpi__label">{label}</span>
    <span className="poe-kpi__value">{value}</span>
    {chip}
  </div>
);
const loadClass = (open: number, cap: number) =>
  cap && open >= cap ? "is-full" : cap && open / cap >= 0.8 ? "is-high" : "";

/** Cohort overview: the four numbers a coordinator checks first, then where progress and workload stand. */
export function CoordinatorOverviewPage() {
  const t = useT();
  const ago = useAgo();
  const fmt = useFmtDate();
  const { toast } = useToast();
  const r = useResource<OverviewModel>("/coordinator/overview");
  const [busy, setBusy] = useState(false);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const o = r.data;
  const k = o.kpis;
  const prog = o.programmes[0];
  const title = prog ? [prog.name, prog.cohort].filter(Boolean).join(" · ") : t("nav.overview");
  const riskShare = o.counts.learners ? k.atRisk.count / o.counts.learners : 0;
  const onTrack = riskShare <= 0.1;
  const diff = k.decidedThisWeek.count - k.decidedThisWeek.lastWeek;
  const exportCsv = async () => {
    setBusy(true);
    try {
      const l = await get<LearnersModel>("/coordinator/learners");
      const head = [
        "Learner",
        "Registration",
        "Portfolio",
        "Criteria covered",
        "Criteria total",
        "Waiting for review",
        "Assessor",
        "Overdue days",
      ];
      const lines = [
        head,
        ...l.rows.map((x) => [
          x.learner.name,
          x.learner.registrationNo ?? "",
          x.state,
          x.covered,
          x.total,
          x.waiting,
          x.assessor.name ?? "",
          x.overdueDays,
        ]),
      ];
      downloadText(
        `progress-${new Date().toISOString().slice(0, 10)}.csv`,
        "﻿" + lines.map((row) => row.map(csvCell).join(",")).join("\n"),
      );
      toast({ title: t("coord.exported"), tone: "success" });
    } catch {
      toast({ title: t("error.title"), message: t("error.why"), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };
  const attnText = (a: OverviewModel["attention"][number]) =>
    a.kind === "overdue"
      ? t("attn.overdue_text", a.params as any)
      : a.kind === "inactive"
        ? t("attn.inactive_text", a.params as any)
        : t("attn.behind_text", { date: fmt(a.params.target), pct: a.params.percent });
  return (
    <div className="poe-page">
      <PageHeader
        title={title}
        display
        purpose={t("coord.meta", {
          learners: o.counts.learners,
          assessors: o.counts.assessors,
          when: ago(o.updatedAt),
        })}
        primaryAction={
          <Button variant="primary" leadingIcon="file" onClick={exportCsv} loading={busy}>
            {t("coord.export")}
          </Button>
        }
      />
      <div className="poe-kpis">
        <Kpi
          label={t("kpi.covered")}
          value={`${k.criteriaCovered.percent}%`}
          chip={
            <StatusChip
              type={onTrack ? "covered" : "waiting"}
              label={t(onTrack ? "kpi.on_track" : "kpi.behind_plan")}
            />
          }
        />
        <Kpi
          label={t("kpi.waiting")}
          value={k.waitingForReview.count}
          chip={
            <StatusChip
              type="waiting"
              label={
                !k.waitingForReview.count
                  ? t("kpi.nothing_waiting")
                  : k.waitingForReview.oldestDays > 0
                    ? t("kpi.oldest", { count: k.waitingForReview.oldestDays })
                    : t("kpi.new_today")
              }
            />
          }
        />
        <Kpi
          label={t("kpi.risk")}
          value={k.atRisk.count}
          chip={
            <StatusChip
              type={k.atRisk.count ? "returned" : "covered"}
              label={t(k.atRisk.count ? "kpi.needs_call" : "kpi.none_risk")}
            />
          }
        />
        <Kpi
          label={t("kpi.decided")}
          value={k.decidedThisWeek.count}
          chip={
            <StatusChip
              type="info"
              label={
                diff > 0
                  ? t("kpi.up_from", { n: k.decidedThisWeek.lastWeek })
                  : diff < 0
                    ? t("kpi.down_from", { n: k.decidedThisWeek.lastWeek })
                    : t("kpi.same_as")
              }
            />
          }
        />
      </div>
      <div className="poe-overview">
        <Card>
          <CardHeader
            title={t("unit.title")}
            action={
              <span className="poe-legend">
                <span>
                  <i className="poe-legend__dot" style={{ background: "var(--brand-600)" }} />
                  {t("unit.covered")}
                </span>
                <span>
                  <i className="poe-legend__dot" style={{ background: "var(--warning)" }} />
                  {t("unit.waiting")}
                </span>
              </span>
            }
          />
          <CardBody>
            {o.units.length ? (
              o.units.map((u) => (
                <div className="poe-unitrow" key={u.id}>
                  <div className="poe-unitrow__head">
                    <span>
                      {(u.code ?? "").replace(/^U-?0*/, "Unit ")} · {u.title}
                    </span>
                    <span className="poe-unitrow__pct">
                      {t("unit.pct", { pct: u.coveredPercent })}
                    </span>
                  </div>
                  <div
                    className="poe-stackbar"
                    role="img"
                    aria-label={`${u.title}: ${t("unit.pct", { pct: u.coveredPercent })}, ${u.waitingPercent}% ${t("unit.waiting")}`}
                  >
                    <span
                      className="poe-stackbar__covered"
                      style={{ width: `${u.coveredPercent}%` }}
                    />
                    <span
                      className="poe-stackbar__waiting"
                      style={{ width: `${u.waitingPercent}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="poe-muted">{t("unit.empty")}</p>
            )}
          </CardBody>
        </Card>
        <div className="poe-overview__col">
          <Card>
            <CardHeader title={t("attn.title")} />
            <CardBody>
              {o.attention.length ? (
                <ul className="poe-attn">
                  {o.attention.map((a) => (
                    <li key={a.portfolioId}>
                      <RouteLink href={`/review/${a.portfolioId}`}>
                        <PersonCell name={a.name} sub={attnText(a)} size={40} />
                        <StatusChip
                          type={a.kind === "behind" ? "waiting" : "returned"}
                          label={t(`attn.${a.kind}` as Key)}
                        />
                      </RouteLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="poe-muted">{t("attn.empty")}</p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title={t("load.title")}
              action={
                <RouteLink href="/assessors" className="poe-textlink">
                  {t("load.manage")}
                </RouteLink>
              }
            />
            <CardBody>
              {o.assessors.length ? (
                o.assessors.map((a) => (
                  <div className={`poe-load ${loadClass(a.open, a.capacity)}`} key={a.id}>
                    <div className="poe-load__head">
                      <span>{a.name}</span>
                      <span className="poe-load__n">
                        {t("load.of", { open: a.open, capacity: a.capacity })}
                      </span>
                    </div>
                    <div
                      className="poe-load__bar"
                      role="img"
                      aria-label={`${a.name}: ${t("load.of", { open: a.open, capacity: a.capacity })}`}
                    >
                      <span
                        style={{
                          width: `${Math.min(100, a.capacity ? (a.open / a.capacity) * 100 : 0)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p className="poe-muted">{t("load.empty")}</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Every learner in the programme with where their portfolio stands. */
export function LearnersPage() {
  const t = useT();
  const go = useNavigate();
  const [tab, setTab] = useState<"all" | "review" | "overdue" | "inactive">("all");
  const [q, setQ] = useState("");
  const qs = new URLSearchParams({ filter: tab });
  if (q.trim()) qs.set("q", q.trim());
  const r = useResource<LearnersModel>(`/coordinator/learners?${qs}`);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const c = r.data.counts;
  type Row = LearnersModel["rows"][number];
  const cols: Column<Row>[] = [
    {
      id: "learner",
      header: t("people.col.learner"),
      primary: true,
      sortValue: (x) => x.learner.name,
      cell: (x) => <PersonCell name={x.learner.name} sub={x.learner.registrationNo} />,
    },
    {
      id: "state",
      header: t("people.col.state"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip
          type={
            x.overdueDays > 0
              ? "returned"
              : x.state === "verified"
                ? "accepted"
                : x.state === "under_review"
                  ? "waiting"
                  : "draft"
          }
          label={
            x.overdueDays > 0
              ? t("queue.status.overdue", { count: x.overdueDays })
              : t(`review.state.${x.state}` as Key)
          }
        />
      ),
    },
    {
      id: "progress",
      header: t("people.col.progress"),
      sortValue: (x) => x.coveredPercent,
      cell: (x) => (
        <span className="poe-numcell">
          {x.coveredPercent}% · {t("people.covered", { covered: x.covered, total: x.total })}
        </span>
      ),
    },
    {
      id: "assessor",
      header: t("people.col.assessor"),
      cell: (x) => x.assessor.name ?? t("people.none"),
    },
    {
      id: "activity",
      header: t("people.col.activity"),
      sortValue: (x) => x.idleDays ?? 9999,
      cell: (x) =>
        x.idleDays === null ? t("people.no_activity") : t("people.days_ago", { count: x.idleDays }),
    },
    {
      id: "open",
      header: "",
      align: "end",
      showOnPhone: true,
      cell: (x) => (
        <Button
          size="S"
          variant="secondary"
          onClick={(e: any) => {
            e?.stopPropagation?.();
            go(`/review/${x.portfolioId}`);
          }}
        >
          {t("people.open")}
        </Button>
      ),
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader title={t("people.title")} display purpose={t("people.purpose")} />
      <div className="poe-toolbar">
        <Pills
          value={tab}
          onChange={setTab}
          label={t("people.title")}
          items={[
            { id: "all", label: t("people.tab.all"), count: c.all },
            { id: "review", label: t("people.tab.review"), count: c.review },
            { id: "overdue", label: t("people.tab.overdue"), count: c.overdue },
            { id: "inactive", label: t("people.tab.inactive"), count: c.inactive },
          ]}
        />
        <TextField
          label={t("people.search")}
          hideLabel
          placeholder={t("people.search")}
          type="search"
          value={q}
          onChange={setQ}
          width="md"
        />
      </div>
      <DataTable
        caption={t("people.caption")}
        columns={cols}
        rows={r.data.rows}
        rowId={(x) => x.portfolioId}
        onRowOpen={(x) => go(`/review/${x.portfolioId}`)}
        empty={{ title: t("people.empty") }}
        loading={r.loading && !r.stale}
        pageSize={25}
      />
    </div>
  );
}

/** Assessor workload, with a panel to move their open portfolios to someone else. */
export function AssessorsPage() {
  const t = useT();
  const fmt = useFmtDate();
  const r = useResource<AssessorsModel>("/coordinator/assessors");
  const [open, setOpen] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [move, setMove] = useState(false);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  type Row = AssessorsModel["rows"][number];
  const cur = r.data.rows.find((x) => x.id === open) ?? null;
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("assr.col.name"),
      primary: true,
      sortValue: (x) => x.name,
      cell: (x) => <PersonCell name={x.name} sub={x.active ? x.email : t("assr.inactive")} />,
    },
    {
      id: "load",
      header: t("assr.col.load"),
      showOnPhone: true,
      sortValue: (x) => x.open,
      cell: (x) => (
        <div className={`poe-load ${loadClass(x.open, x.capacity)}`} style={{ minWidth: 160 }}>
          <div className="poe-load__head">
            <span />
            <span className="poe-load__n">
              {t("load.of", { open: x.open, capacity: x.capacity })}
            </span>
          </div>
          <div className="poe-load__bar">
            <span
              style={{ width: `${Math.min(100, x.capacity ? (x.open / x.capacity) * 100 : 0)}%` }}
            />
          </div>
        </div>
      ),
    },
    {
      id: "overdue",
      header: t("assr.col.overdue"),
      sortValue: (x) => x.overdue,
      cell: (x) =>
        x.overdue ? (
          <StatusChip type="returned" label={String(x.overdue)} size="sm" />
        ) : (
          <span className="poe-numcell">0</span>
        ),
    },
    {
      id: "decided",
      header: t("assr.col.decided"),
      sortValue: (x) => x.decidedThisWeek,
      cell: (x) => <span className="poe-numcell">{x.decidedThisWeek}</span>,
    },
    {
      id: "manage",
      header: "",
      align: "end",
      showOnPhone: true,
      cell: (x) => (
        <Button
          size="S"
          variant="secondary"
          disabled={!x.open}
          onClick={(e: any) => {
            e?.stopPropagation?.();
            setSel([]);
            setOpen(x.id);
          }}
        >
          {t("assr.manage")}
        </Button>
      ),
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader title={t("assr.title")} display purpose={t("assr.purpose")} />
      <DataTable
        caption={t("assr.caption")}
        columns={cols}
        rows={r.data.rows}
        rowId={(x) => x.id}
        pageSize={25}
      />
      <SideSheet
        open={!!cur}
        onClose={() => setOpen(null)}
        title={cur ? t("assr.sheet.title", { name: cur.name }) : ""}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setOpen(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={!sel.length} onClick={() => setMove(true)}>
              {t("assr.sheet.move")}
            </Button>
          </>
        }
      >
        {cur?.portfolios.length ? (
          <div className="poe-stack-v">
            {cur.portfolios.map((p) => (
              <Checkbox
                key={p.portfolioId}
                label={`${p.learner} · ${fmt(p.dueAt)}`}
                checked={sel.includes(p.portfolioId)}
                onChange={(v) =>
                  setSel(v ? [...sel, p.portfolioId] : sel.filter((x) => x !== p.portfolioId))
                }
              />
            ))}
          </div>
        ) : (
          <p className="poe-muted">{t("assr.sheet.empty")}</p>
        )}
      </SideSheet>
      <HandoverDialog
        open={move}
        portfolioIds={sel}
        onClose={() => setMove(false)}
        onDone={() => {
          setSel([]);
          setOpen(null);
          r.reload();
        }}
      />
    </div>
  );
}
