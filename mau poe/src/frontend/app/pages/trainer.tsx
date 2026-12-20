import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Dialog,
  InlineAlert,
  PageHeader,
  SideSheet,
  StatusChip,
  TextArea,
  TextField,
  useToast,
  type Column,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { useSession } from "../session";
import { PersonCell, Pills, useAgo, useFmtDate } from "../staff-ui";
import type { TrainerLearnerModel, TrainerLearnersModel, TrainerOverview } from "../staff-models";

const Kpi = ({ label, value, chip }: { label: string; value: string | number; chip: any }) => (
  <div className="poe-kpi">
    <span className="poe-kpi__label">{label}</span>
    <span className="poe-kpi__value">{value}</span>
    {chip}
  </div>
);
const NEED_CHIP = { returned: "returned", inactive: "draft", behind: "waiting" } as const;
const STATE_CHIP: Record<string, "waiting" | "draft" | "returned" | "accepted" | "info"> = {
  active: "draft",
  under_review: "waiting",
  returned: "returned",
  verified: "accepted",
  submitted: "info",
};

/** A trainer's day: how the group is doing, and who needs a hand first. */
export function TrainerHomePage() {
  const t = useT();
  const ago = useAgo();
  const fmt = useFmtDate();
  const { session } = useSession();
  const r = useResource<TrainerOverview>("/trainer/overview");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const o = r.data;
  const k = o.kpis;
  const first = (session?.user.name ?? "").split(" ")[0];
  const text = (a: TrainerOverview["attention"][number]) =>
    a.kind === "returned"
      ? t("trainer.help.returned", { count: a.params.count })
      : a.kind === "inactive"
        ? t("trainer.help.inactive", { days: a.params.days })
        : t("trainer.help.behind", { percent: a.params.percent, target: fmt(a.params.target) });
  const stages: Array<[Key, number]> = [
    ["trainer.stage.active", o.stages.active],
    ["trainer.stage.review", o.stages.review],
    ["trainer.stage.returned", o.stages.returned],
    ["trainer.stage.verified", o.stages.verified],
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("trainer.title", { name: first })}
        display
        purpose={[
          o.programme
            ? `${o.programme.name}${o.programme.cohort ? " · " + o.programme.cohort : ""}`
            : null,
          t("trainer.purpose", { learners: o.counts.learners, when: ago(o.updatedAt) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <div className="poe-kpis">
        <Kpi
          label={t("trainer.kpi.progress")}
          value={`${k.coveredPercent}%`}
          chip={<StatusChip type="covered" label={t("trainer.kpi.on_track")} />}
        />
        <Kpi
          label={t("trainer.kpi.review")}
          value={k.waitingForReview}
          chip={<StatusChip type="waiting" label={t("trainer.kpi.waiting_chip")} />}
        />
        <Kpi
          label={t("trainer.kpi.help")}
          value={k.needsHelp}
          chip={
            <StatusChip
              type={k.needsHelp ? "returned" : "covered"}
              label={t(k.needsHelp ? "trainer.kpi.some_help" : "trainer.kpi.none_help")}
            />
          }
        />
        <Kpi
          label={t("trainer.kpi.actions")}
          value={k.actionsOpen}
          chip={
            <StatusChip
              type={k.actionsOverdue ? "returned" : "covered"}
              label={t(k.actionsOverdue ? "trainer.kpi.overdue_actions" : "trainer.kpi.no_actions")}
            />
          }
        />
      </div>
      <div className="poe-overview">
        <div className="poe-overview__col">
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
              {o.units.map((u) => (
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
                    aria-label={`${u.title}: ${u.coveredPercent}%`}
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
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("trainer.stages.title")} />
            <CardBody>
              <div
                className="poe-rvstats"
                style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
              >
                {stages.map(([key, n]) => (
                  <div className="poe-rvstat" key={key}>
                    <b>{n}</b>
                    <span>{t(key)}</span>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>
        <Card>
          <CardHeader
            title={t("trainer.help.title")}
            action={
              <RouteLink href="/learners" className="poe-textlink">
                {t("nav.my_learners")}
              </RouteLink>
            }
          />
          <CardBody>
            {o.attention.length ? (
              <ul className="poe-attn">
                {o.attention.map((a) => (
                  <li key={a.portfolioId}>
                    <RouteLink href={`/learners?open=${a.portfolioId}`}>
                      <PersonCell name={a.name} sub={text(a)} size={40} />
                      <StatusChip
                        type={NEED_CHIP[a.kind]}
                        label={t(`trainer.help.kind.${a.kind}` as Key)}
                      />
                    </RouteLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="poe-muted">{t("trainer.help.empty")}</p>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function RemindDialog({
  pid,
  name,
  onClose,
  onDone,
}: {
  pid: string;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [msg, setMsg] = useState(t("tl.remind_default", { name: name.split(" ")[0] }));
  const act = useAction(async () => post(`/trainer/learners/${pid}/remind`, { message: msg }));
  const send = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t("tl.remind_sent"), tone: "success" });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("tl.remind_title", { name })}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={send}
            loading={act.busy}
            disabled={msg.trim().length < 10 || msg.length > 300}
          >
            {t("tl.remind_send")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <TextArea
          label={t("tl.remind_msg")}
          help={t("tl.remind_help")}
          value={msg}
          onChange={setMsg}
          rows={4}
          maxLength={300}
          required
        />
        {act.error ? (
          <InlineAlert tone="danger" title={act.error.title} live>
            {act.error.why} {act.error.next}
          </InlineAlert>
        ) : null}
      </div>
    </Dialog>
  );
}

function LearnerSheet({
  pid,
  onClose,
  onReload,
}: {
  pid: string;
  onClose: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const fmt = useFmtDate();
  const r = useResource<TrainerLearnerModel>(`/trainer/learners/${pid}`);
  const [remind, setRemind] = useState(false);
  const m = r.data;
  return (
    <SideSheet
      open
      onClose={onClose}
      title={m ? m.portfolio.learner.name : t("tl.title")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.back")}
          </Button>
          <Button variant="primary" onClick={() => setRemind(true)} disabled={!m}>
            {t("tl.remind")}
          </Button>
        </>
      }
    >
      {r.error && !m ? (
        <LoadError error={r.error} onRetry={r.reload} />
      ) : !m ? (
        <PageSkeleton />
      ) : (
        <div className="poe-stack-v">
          <h3 className="poe-h3">{t("tl.sheet.progress")}</h3>
          {m.units.map((u) => (
            <div key={u.id}>
              <b>
                {(u.code ?? "").replace(/^U-?0*/, "Unit ")} · {u.title}
              </b>
              <div className="poe-chips" style={{ marginTop: 6 }}>
                {u.criteria.map((c) => (
                  <StatusChip
                    key={c.id}
                    type={
                      c.state === "covered"
                        ? "covered"
                        : c.state === "waiting"
                          ? "waiting"
                          : "missing"
                    }
                    label={c.code}
                    size="sm"
                  />
                ))}
              </div>
            </div>
          ))}
          <h3 className="poe-h3">{t("tl.sheet.evidence")}</h3>
          {m.evidence.length ? (
            <ul className="poe-attn">
              {m.evidence.map((e) => (
                <li key={e.id}>
                  <span
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "10px 0",
                    }}
                  >
                    <span className="poe-person__t">
                      <span className="poe-person__name">{e.title}</span>
                      <span className="poe-person__sub">
                        {fmt(e.collectedAt)}
                        {e.criteria.length ? ` · ${e.criteria.join(", ")}` : ""}
                      </span>
                    </span>
                    <StatusChip
                      type={
                        e.status === "accepted"
                          ? "accepted"
                          : e.status === "returned"
                            ? "returned"
                            : "waiting"
                      }
                      label={e.status}
                      size="sm"
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="poe-muted">{t("tl.sheet.no_evidence")}</p>
          )}
          <h3 className="poe-h3">{t("tl.sheet.feedback")}</h3>
          {m.feedback.length ? (
            m.feedback.map((f) => (
              <div className="poe-fbitem" key={f.id}>
                <p>{f.text}</p>
                <span className="poe-muted">{f.nextStep}</span>
              </div>
            ))
          ) : (
            <p className="poe-muted">{t("tl.sheet.no_feedback")}</p>
          )}
        </div>
      )}
      {remind && m ? (
        <RemindDialog
          pid={pid}
          name={m.portfolio.learner.name}
          onClose={() => setRemind(false)}
          onDone={onReload}
        />
      ) : null}
    </SideSheet>
  );
}

/** Every learner the trainer coaches, with the ones who need a hand first. */
export function TrainerLearnersPage() {
  const t = useT();
  const ago = useAgo();
  const init = new URLSearchParams(location.search).get("open");
  const [tab, setTab] = useState<"all" | "needs" | "returned" | "inactive">("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(init);
  const qs = new URLSearchParams({ filter: tab });
  if (q.trim()) qs.set("q", q.trim());
  const r = useResource<TrainerLearnersModel>(`/trainer/learners?${qs}`);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const c = r.data.counts;
  type Row = TrainerLearnersModel["rows"][number];
  const cols: Column<Row>[] = [
    {
      id: "learner",
      header: t("tl.col.learner"),
      primary: true,
      sortValue: (x) => x.learner.name,
      cell: (x) => <PersonCell name={x.learner.name} sub={x.learner.registrationNo} />,
    },
    {
      id: "state",
      header: t("tl.col.state"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip type={STATE_CHIP[x.state] ?? "draft"} label={t(`tl.state.${x.state}` as Key)} />
      ),
    },
    {
      id: "progress",
      header: t("tl.col.progress"),
      sortValue: (x) => x.coveredPercent,
      cell: (x) => (
        <span className="poe-numcell">
          {x.coveredPercent}% · {t("people.covered", { covered: x.covered, total: x.total })}
        </span>
      ),
    },
    {
      id: "needs",
      header: t("tl.col.needs"),
      cell: (x) =>
        x.needs.length ? (
          <span className="poe-chips">
            {x.needs.map((n) => (
              <StatusChip key={n} type={NEED_CHIP[n]} label={t(`tl.need.${n}` as Key)} size="sm" />
            ))}
          </span>
        ) : (
          t("tl.none")
        ),
    },
    {
      id: "activity",
      header: t("tl.col.activity"),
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
            setOpen(x.portfolioId);
          }}
        >
          {t("tl.open")}
        </Button>
      ),
    },
  ];
  void ago;
  return (
    <div className="poe-page">
      <PageHeader title={t("tl.title")} display purpose={t("tl.purpose")} />
      <div className="poe-toolbar">
        <Pills
          value={tab}
          onChange={setTab}
          label={t("tl.title")}
          items={[
            { id: "all", label: t("tl.tab.all"), count: c.all },
            { id: "needs", label: t("tl.tab.needs"), count: c.needs },
            { id: "returned", label: t("tl.tab.returned"), count: c.returned },
            { id: "inactive", label: t("tl.tab.inactive"), count: c.inactive },
          ]}
        />
        <TextField
          label={t("tl.search")}
          hideLabel
          placeholder={t("tl.search")}
          type="search"
          value={q}
          onChange={setQ}
          width="md"
        />
      </div>
      <DataTable
        caption={t("tl.caption")}
        columns={cols}
        rows={r.data.rows}
        rowId={(x) => x.portfolioId}
        onRowOpen={(x) => setOpen(x.portfolioId)}
        empty={{ title: t("tl.empty") }}
        loading={r.loading && !r.stale}
        pageSize={25}
      />
      {open ? <LearnerSheet pid={open} onClose={() => setOpen(null)} onReload={r.reload} /> : null}
    </div>
  );
}
