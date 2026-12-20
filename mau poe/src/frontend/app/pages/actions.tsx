import { useState } from "react";
import {
  Button,
  DataTable,
  Dialog,
  InlineAlert,
  PageHeader,
  StatusChip,
  TextArea,
  useToast,
  type Column,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useSession } from "../session";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { PersonCell, Pills, useFmtDate } from "../staff-ui";
import type { ActionRow, ActionsModel } from "../staff-models";

const CHIP = { open: "waiting", overdue: "returned", done: "info", closed: "accepted" } as const;
const SEV = { minor: "info", major: "waiting", critical: "returned" } as const;

function NoteDialog({
  row,
  mode,
  onClose,
  onDone,
}: {
  row: ActionRow;
  mode: "done" | "closed";
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [note, setNote] = useState("");
  const act = useAction(async () => post(`/actions/${row.id}`, { status: mode, note }));
  const save = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t(mode === "done" ? "act.done_saved" : "act.close_saved"), tone: "success" });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(mode === "done" ? "act.done_title" : "act.close_title")}
      description={row.title}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={save}
            loading={act.busy}
            disabled={note.trim().length < 10}
          >
            {t(mode === "done" ? "act.done" : "act.close")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        {mode === "closed" && row.doneNote ? (
          <InlineAlert tone="info">{row.doneNote}</InlineAlert>
        ) : null}
        <TextArea
          label={t(mode === "done" ? "act.done_note" : "act.close_note")}
          help={t("act.done_help")}
          value={note}
          onChange={setNote}
          rows={3}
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

/** Corrective actions. A verifier sees what they raised and closes finished work; anyone else sees what they were asked to fix. */
export function ActionsPage() {
  const t = useT();
  const go = useNavigate();
  const { session } = useSession();
  const isVerifierWorkspace = session?.persona === "verifier";
  const fmt = useFmtDate();
  const [tab, setTab] = useState<"open" | "done" | "closed" | "all">("open");
  const r = useResource<ActionsModel>(`/actions?tab=${tab}`);
  const [dlg, setDlg] = useState<{ row: ActionRow; mode: "done" | "closed" } | null>(null);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const verifier = d.view === "verifier";
  const cols: Column<ActionRow>[] = [
    {
      id: "title",
      header: t("act.col.action"),
      primary: true,
      cell: (x) => (
        <span className="poe-person__t">
          <span className="poe-person__name">{x.title}</span>
          {x.learner ? (
            <span className="poe-person__sub">{t("act.about", { name: x.learner })}</span>
          ) : null}
        </span>
      ),
    },
    ...(verifier
      ? [
          {
            id: "owner",
            header: t("act.col.owner"),
            sortValue: (x: ActionRow) => x.owner.name ?? "",
            cell: (x: ActionRow) => <PersonCell name={x.owner.name ?? x.owner.id} />,
          } as Column<ActionRow>,
        ]
      : []),
    {
      id: "severity",
      header: t("act.col.severity"),
      cell: (x) => (
        <StatusChip type={SEV[x.severity]} label={t(`vp.sev.${x.severity}` as Key)} size="sm" />
      ),
    },
    {
      id: "due",
      header: t("act.col.due"),
      sortValue: (x) => x.dueAt,
      cell: (x) =>
        x.daysOverdue ? (
          <span style={{ color: "var(--danger)" }}>
            {t("act.overdue_days", { count: x.daysOverdue })}
          </span>
        ) : (
          fmt(x.dueAt)
        ),
    },
    {
      id: "state",
      header: t("act.col.status"),
      showOnPhone: true,
      cell: (x) => <StatusChip type={CHIP[x.state]} label={t(`act.state.${x.state}` as Key)} />,
    },
    {
      id: "do",
      header: "",
      align: "end",
      showOnPhone: true,
      cell: (x) => {
        if (!verifier && (x.state === "open" || x.state === "overdue"))
          return (
            <Button size="S" variant="primary" onClick={() => setDlg({ row: x, mode: "done" })}>
              {t("act.done")}
            </Button>
          );
        if (verifier && x.state === "done")
          return (
            <Button size="S" variant="primary" onClick={() => setDlg({ row: x, mode: "closed" })}>
              {t("act.close")}
            </Button>
          );
        if (verifier && isVerifierWorkspace && x.portfolioId)
          return (
            <Button size="S" variant="secondary" onClick={() => go(`/verify/${x.portfolioId}`)}>
              {t("verify.open")}
            </Button>
          );
        return null;
      },
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("act.title")}
        display
        purpose={t(verifier ? "act.purpose_verifier" : "act.purpose_owner")}
      />
      <div className="poe-kpis">
        <div className="poe-kpi">
          <span className="poe-kpi__label">{t("act.kpi.completion")}</span>
          <span className="poe-kpi__value">{Math.round(d.completionPercent)}%</span>
        </div>
        <div className="poe-kpi">
          <span className="poe-kpi__label">{t("act.kpi.open")}</span>
          <span className="poe-kpi__value">{d.counts.open}</span>
        </div>
        <div className="poe-kpi">
          <span className="poe-kpi__label">{t("act.kpi.overdue")}</span>
          <span className="poe-kpi__value">{d.counts.overdue}</span>
        </div>
        <div className="poe-kpi">
          <span className="poe-kpi__label">{t("act.kpi.waiting")}</span>
          <span className="poe-kpi__value">{d.counts.done}</span>
        </div>
      </div>
      <Pills
        value={tab}
        onChange={setTab}
        label={t("act.title")}
        items={[
          { id: "open", label: t("act.tab.open"), count: d.counts.open },
          { id: "done", label: t("act.tab.done"), count: d.counts.done },
          { id: "closed", label: t("act.tab.closed"), count: d.counts.closed },
          { id: "all", label: t("act.tab.all"), count: d.counts.all },
        ]}
      />
      <DataTable
        caption={t("act.caption")}
        columns={cols}
        rows={d.rows}
        rowId={(x) => x.id}
        empty={{ title: t("act.empty") }}
        loading={r.loading && !r.stale}
        pageSize={25}
      />
      {dlg ? (
        <NoteDialog row={dlg.row} mode={dlg.mode} onClose={() => setDlg(null)} onDone={r.reload} />
      ) : null}
    </div>
  );
}
