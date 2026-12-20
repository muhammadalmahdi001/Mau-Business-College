import { useEffect, useMemo, useState } from "react";
import {
  Button,
  DataTable,
  Dialog,
  Icon,
  InlineAlert,
  PageHeader,
  Select,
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
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { Pills, PersonCell, QUEUE_CHIP, useDueLabel, useFmtDate } from "../staff-ui";
import type { Candidate, QueueModel, QueueRow } from "../staff-models";

/** Move one or more portfolios to another assessor. Candidates are checked on the server: capacity, programme and conflicts of interest. */
export function HandoverDialog({
  open,
  portfolioIds,
  onClose,
  onDone,
}: {
  open: boolean;
  portfolioIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const r = useResource<{ candidates: Candidate[] }>(
    open && portfolioIds[0] ? `/review/portfolios/${portfolioIds[0]}/handover` : null,
  );
  const act = useAction(async () =>
    post<{ done: string[]; skipped: unknown[] }>("/review/handover", {
      portfolioIds,
      toAssessorId: to,
      reason,
    }),
  );
  useEffect(() => {
    if (open) {
      setTo("");
      setReason("");
      act.clear();
    } /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [open]);
  const options = (r.data?.candidates ?? [])
    .filter((c) => c.reason !== "current")
    .map((c) => ({
      value: c.id,
      label: c.eligible
        ? t("handover.option", { name: c.name, open: c.open, capacity: c.capacity })
        : `${c.name} · ${t(`handover.why.${c.reason}` as Key)}`,
      disabled: !c.eligible,
    }));
  const none = !!r.data && !options.some((o) => !o.disabled);
  const ready = !!to && reason.trim().length >= 10;
  const go = async () => {
    const res = await act.run();
    if (!res) return;
    const n = res.done.length;
    toast({
      title: t("handover.done", { count: n }),
      message: res.skipped.length
        ? t("handover.skipped", { count: res.skipped.length })
        : undefined,
      tone: res.skipped.length ? "warning" : "success",
    });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("handover.title")}
      description={t("handover.purpose", { count: portfolioIds.length })}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={go} loading={act.busy} disabled={!ready || none}>
            {t("handover.confirm")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        {r.loading && !r.data ? <p className="poe-muted">{t("handover.loading")}</p> : null}
        {none ? <InlineAlert tone="warning">{t("handover.none_eligible")}</InlineAlert> : null}
        <Select
          label={t("handover.to")}
          value={to}
          onChange={setTo}
          options={options}
          placeholder={t("handover.to_pick")}
          width="full"
        />
        <TextArea
          label={t("handover.reason")}
          help={t("handover.reason_help")}
          value={reason}
          onChange={setReason}
          rows={3}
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

/** The assessor's main screen, and the coordinator's view of every open review. */
export function ReviewQueuePage() {
  const t = useT();
  const go = useNavigate();
  const due = useDueLabel();
  const fmt = useFmtDate();
  const [tab, setTab] = useState<"waiting" | "overdue" | "resubmitted" | "decided">("waiting");
  const [unit, setUnit] = useState("");
  const [sort, setSort] = useState("oldest");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const qs = new URLSearchParams({ tab, sort });
  if (unit) qs.set("unit", unit);
  if (q.trim()) qs.set("q", q.trim());
  const r = useResource<QueueModel>(`/review/queue?${qs}`);
  useEffect(() => setSel([]), [tab, unit, q]);
  const m = r.data;
  const cols = useMemo<Column<QueueRow>[]>(() => {
    const all = m?.scope === "all";
    const base: Column<QueueRow>[] = [
      {
        id: "learner",
        header: t("queue.col.learner"),
        primary: true,
        sortValue: (x) => x.learner.name,
        cell: (x) => <PersonCell name={x.learner.name} />,
      },
      {
        id: "unit",
        header: t("queue.col.unit"),
        cell: (x) =>
          x.unit
            ? `${x.unit.code ? x.unit.code.replace(/^U-?/, "Unit ") + " · " : ""}${x.unit.title}`
            : "—",
      },
    ];
    if (tab === "decided")
      base.push({ id: "decided", header: t("queue.col.decided"), cell: (x) => fmt(x.decidedAt) });
    else
      base.push({
        id: "evidence",
        header: t("queue.col.evidence"),
        cell: (x) => t("queue.items", { count: x.evidenceCount }),
      });
    if (all)
      base.push({
        id: "assessor",
        header: t("queue.col.assessor"),
        cell: (x) => x.assessor.name ?? "—",
      });
    if (tab !== "decided") {
      base.push({
        id: "status",
        header: t("queue.col.status"),
        showOnPhone: true,
        cell: (x) => (
          <StatusChip
            type={QUEUE_CHIP[x.status]}
            label={
              x.status === "overdue"
                ? t("queue.status.overdue", { count: x.overdueDays })
                : t(`queue.status.${x.status}` as Key)
            }
          />
        ),
      });
      base.push({
        id: "due",
        header: t("queue.col.due"),
        sortValue: (x) => x.dueAt,
        cell: (x) => <span className="poe-numcell">{due(x.dueAt, x.overdueDays)}</span>,
      });
    }
    base.push({
      id: "open",
      header: "",
      align: "end",
      showOnPhone: true,
      cell: (x) => (
        <Button
          size="S"
          variant={x.status === "overdue" ? "primary" : "secondary"}
          onClick={(e: any) => {
            e?.stopPropagation?.();
            go(`/review/${x.portfolioId}`);
          }}
        >
          {tab === "decided" ? t("queue.open") : t("queue.review")}
        </Button>
      ),
    });
    return base;
  }, [m?.scope, tab, t, due, fmt, go]);

  if (r.error && !m) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!m) return <PageSkeleton />;
  const full = !!m.capacity && m.capacity.open >= m.capacity.capacity;
  const purposeKey = (m.scope === "all" ? "queue.purpose_all" : "queue.purpose") as "queue.purpose";
  const tabs = [
    {
      id: "waiting" as const,
      label: t(m.scope === "all" ? "queue.tab.waiting_all" : "queue.tab.waiting"),
      count: m.counts.waiting,
    },
    { id: "overdue" as const, label: t("queue.tab.overdue"), count: m.counts.overdue },
    { id: "resubmitted" as const, label: t("queue.tab.resubmitted"), count: m.counts.resubmitted },
    { id: "decided" as const, label: t("queue.tab.decided"), count: m.counts.decided },
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("queue.title")}
        display
        purpose={t(purposeKey, { count: m.counts.waiting })}
        primaryAction={
          m.capacity ? (
            <span className={`poe-capacity${full ? " is-full" : ""}`}>
              <Icon name={full ? "alert" : "check"} size={16} />
              {t(full ? "queue.capacity_full" : "queue.capacity", {
                open: m.capacity.open,
                capacity: m.capacity.capacity,
              })}
            </span>
          ) : undefined
        }
      />
      <div className="poe-toolbar">
        <Pills items={tabs} value={tab} onChange={setTab} label={t("queue.filter")} />
        <div className="poe-toolbar__right">
          <TextField
            label={t("queue.search")}
            hideLabel
            placeholder={t("queue.search")}
            type="search"
            value={q}
            onChange={setQ}
            width="sm"
          />
          <Select
            label={t("queue.unit")}
            hideLabel
            value={unit}
            onChange={setUnit}
            width="sm"
            options={[
              { value: "", label: t("queue.unit_all") },
              ...m.units.map((u) => ({ value: u.id, label: u.title })),
            ]}
          />
          <Select
            label={t("queue.sort")}
            hideLabel
            value={sort}
            onChange={setSort}
            width="sm"
            options={[
              { value: "oldest", label: t("queue.sort.oldest") },
              { value: "learner", label: t("queue.sort.learner") },
            ]}
          />
        </div>
      </div>
      <DataTable
        caption={t("queue.caption")}
        columns={cols}
        rows={m.rows}
        rowId={(x) => x.portfolioId}
        loading={r.loading && !r.stale}
        onRowOpen={(x) => go(`/review/${x.portfolioId}`)}
        selectable={tab !== "decided"}
        selected={sel}
        onSelectedChange={setSel}
        bulkActions={
          <Button size="S" variant="secondary" onClick={() => setMoving(true)}>
            {t("queue.assign")}
          </Button>
        }
        empty={{
          title: q || unit ? t("queue.empty_filtered") : t("queue.empty.title"),
          description: q || unit ? undefined : t("queue.empty.body"),
        }}
        pageSize={25}
      />
      <HandoverDialog
        open={moving}
        portfolioIds={sel}
        onClose={() => setMoving(false)}
        onDone={() => {
          setSel([]);
          r.reload();
        }}
      />
    </div>
  );
}
