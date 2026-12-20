import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  StatusChip,
  Timeline,
  formatDate,
  useDesign,
  useToast,
  Checkbox,
  TextArea,
  type StatusType,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { FactList, MetricTile, TileRow, Widget } from "../dash/widgets";
import type { AppealRow, AppealableModel, AppealsModel } from "./models";
import "./f4b.css";

export const APPEAL_CHIP: Record<AppealRow["status"], StatusType> = {
  filed: "waiting",
  acknowledged: "waiting",
  under_review: "info",
  upheld: "covered",
  not_upheld: "neutral",
  withdrawn: "neutral",
};

/** The learner's appeals: file a new one for a decision they disagree with, and follow the ones already filed. */
export function AppealsPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const list = useResource<AppealsModel>("/appeals");
  const elig = useResource<AppealableModel>("/appeals/eligible");
  const [dialog, setDialog] = useState<string | null>(null);
  if (list.error && !list.data) return <LoadError error={list.error} onRetry={list.reload} />;
  if (!list.data || !elig.data) return <PageSkeleton />;
  const d = list.data;
  const open = elig.data.items.filter((i) => i.eligible);
  return (
    <div className="poe-page poe-f4b">
      <PageHeader title={t("ap.title")} purpose={t("ap.purpose", { days: elig.data.windowDays })} />
      <TileRow>
        <MetricTile
          label={t("ap.tile.open")}
          value={d.openCount}
          icon="flag"
          tone={d.openCount ? "info" : "neutral"}
          caption={t("ap.tile.open_caption")}
        />
        <MetricTile
          label={t("ap.tile.eligible")}
          value={open.length}
          icon="document-check"
          tone={open.length ? "warning" : "neutral"}
          caption={t("ap.tile.eligible_caption")}
        />
        <MetricTile
          label={t("ap.tile.upheld")}
          value={d.items.filter((i) => i.status === "upheld").length}
          icon="check-circle"
          caption={t("ap.tile.upheld_caption")}
        />
        <MetricTile
          label={t("ap.tile.total")}
          value={d.total}
          icon="history"
          caption={t("ap.tile.total_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("ap.filed.title")}
          id="ap-filed"
          empty={
            d.items.length
              ? null
              : { title: t("ap.filed.empty_title"), description: t("ap.filed.empty_body") }
          }
        >
          <ul className="poe-f4b-logs">
            {d.items.map((a) => (
              <li key={a.id} className="poe-f4b-log">
                <div className="poe-f4b-log__date">
                  <strong>{formatDate(a.filedAt, locale, timeZone)}</strong>
                  <span>{t("ap.days_open", { count: a.daysOpen })}</span>
                </div>
                <div className="poe-f4b-log__body">
                  <p>
                    <strong>{a.criterion.code ?? ""}</strong>{" "}
                    {a.criterion.text ?? t("ap.whole_unit")}
                  </p>
                  <p className="poe-muted">
                    {a.grounds.map((g) => t(`ap.ground.${g.code}` as Key)).join(", ")}
                  </p>
                </div>
                <div className="poe-f4b-log__side">
                  <StatusChip
                    type={APPEAL_CHIP[a.status]}
                    label={t(`ap.status.${a.status}` as Key)}
                  />
                  <Button variant="tertiary" size="S" onClick={() => nav(`/appeals/${a.id}`)}>
                    {t("ap.open")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Widget>
        <Widget
          title={t("ap.eligible.title")}
          id="ap-eligible"
          empty={
            elig.data.items.length
              ? null
              : { title: t("ap.eligible.empty_title"), description: t("ap.eligible.empty_body") }
          }
        >
          <ul className="poe-f4b-logs">
            {elig.data.items.map((i) => (
              <li key={i.decisionId} className="poe-f4b-log">
                <div className="poe-f4b-log__body">
                  <p>
                    <strong>{i.code ?? ""}</strong> {i.text}
                  </p>
                  <p className="poe-muted">
                    {i.eligible
                      ? t("ap.eligible.days_left", { count: i.daysLeft, date: i.deadline })
                      : i.reasons.join("; ")}
                  </p>
                </div>
                <div className="poe-f4b-log__side">
                  <Button
                    variant="secondary"
                    size="S"
                    disabled={!i.eligible}
                    disabledReason={i.reasons[0]}
                    onClick={() => setDialog(i.decisionId)}
                  >
                    {t("ap.file")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Widget>
      </div>
      <FileDialog
        open={!!dialog}
        decisionId={dialog}
        data={elig.data}
        onClose={() => setDialog(null)}
        onFiled={(id) => {
          setDialog(null);
          nav(`/appeals/${id}`);
        }}
      />
    </div>
  );
}

function FileDialog({
  open,
  decisionId,
  data,
  onClose,
  onFiled,
}: {
  open: boolean;
  decisionId: string | null;
  data: AppealableModel;
  onClose: () => void;
  onFiled: (id: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [informal, setInformal] = useState(false);
  const file = useAction(async () =>
    post<{ id: string }>("/appeals", {
      decisionId,
      informalTried: informal,
      grounds: Object.entries(picked).map(([code, statement]) => ({ code, statement })),
    }),
  );
  const item = data.items.find((i) => i.decisionId === decisionId);
  const go = async () => {
    const r = await file.run();
    if (r) {
      toast.toast({ title: t("ap.filed_toast"), tone: "success" });
      setPicked({});
      onFiled(r.id);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("ap.dialog.title")}
      description={item ? `${item.code ?? ""} ${item.text ?? ""}` : undefined}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={go}
            loading={file.busy}
            disabled={!Object.keys(picked).length}
          >
            {t("ap.dialog.file")}
          </Button>
        </>
      }
    >
      <div className="poe-f4b-form">
        {item?.rationale ? (
          <InlineAlert tone="info" title={t("ap.dialog.original")}>
            {item.rationale}
          </InlineAlert>
        ) : null}
        <p>{t("ap.dialog.grounds_help")}</p>
        {data.grounds.map((g) => (
          <div key={g} className="poe-f4b-ground">
            <Checkbox
              label={t(`ap.ground.${g}` as Key)}
              checked={g in picked}
              onChange={(on) => {
                const n = { ...picked };
                if (on) n[g] = "";
                else delete n[g];
                setPicked(n);
              }}
            />
            {g in picked ? (
              <TextArea
                label={t("ap.dialog.statement")}
                help={t("ap.dialog.statement_help")}
                value={picked[g]}
                onChange={(v) => setPicked({ ...picked, [g]: v })}
                rows={3}
                maxLength={1000}
              />
            ) : null}
          </div>
        ))}
        <Checkbox label={t("ap.dialog.informal")} checked={informal} onChange={setInformal} />
        {file.error ? (
          <InlineAlert tone="danger" title={file.error.title} live>
            {file.error.why} {file.error.next}
          </InlineAlert>
        ) : null}
      </div>
    </Dialog>
  );
}

/** One appeal: the grounds, the original decision beside it, and what has happened since. */
export function AppealDetailPage({ id }: { id: string }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const nav = useNavigate();
  const r = useResource<AppealRow>(`/appeals/${id}`);
  const [confirm, setConfirm] = useState(false);
  const withdraw = useAction(async () => post(`/appeals/${id}/withdraw`));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const a = r.data;
  return (
    <div className="poe-page poe-f4b">
      <PageHeader
        title={t("ap.detail.title")}
        purpose={`${a.criterion.code ?? ""} ${a.criterion.text ?? ""}`}
        secondaryActions={
          <Button variant="tertiary" leadingIcon="arrow-left" onClick={() => nav("/appeals")}>
            {t("ap.back")}
          </Button>
        }
      />
      <TileRow>
        <MetricTile
          label={t("ap.detail.status")}
          value={t(`ap.status.${a.status}` as Key)}
          icon="flag"
        />
        <MetricTile
          label={t("ap.detail.filed")}
          value={formatDate(a.filedAt, locale, timeZone)}
          icon="calendar"
          caption={t("ap.days_open", { count: a.daysOpen })}
        />
        <MetricTile
          label={t("ap.detail.grounds")}
          value={a.grounds.length}
          icon="list"
          caption={t("ap.detail.grounds_caption")}
        />
      </TileRow>
      {a.outcomeNote ? (
        <InlineAlert
          tone={a.status === "upheld" ? "success" : "info"}
          title={t("ap.detail.outcome", { status: t(`ap.status.${a.status}` as Key) })}
        >
          {a.outcomeNote}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main-rev">
        <div className="poe-stack-v">
          <Card>
            <CardHeader title={t("ap.detail.your_grounds")} />
            <CardBody>
              <ul className="poe-f4b-list">
                {a.grounds.map((g) => (
                  <li key={g.code}>
                    <strong>{t(`ap.ground.${g.code}` as Key)}</strong>
                    <p>{g.statement}</p>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
          {a.original ? (
            <Widget title={t("ap.detail.original")} id="ap-original">
              <FactList
                items={[
                  { label: t("ap.detail.original_result"), value: t("ap.detail.not_yet") },
                  {
                    label: t("ap.detail.original_on"),
                    value: formatDate(a.original.decidedAt, locale, timeZone),
                  },
                  { label: t("ap.detail.original_why"), value: a.original.rationale ?? "–" },
                ]}
              />
              <p className="poe-muted">{t("ap.detail.kept")}</p>
            </Widget>
          ) : null}
        </div>
        <div className="poe-stack-v">
          <Widget title={t("ap.detail.history")} id="ap-history">
            <Timeline
              items={[...a.events].reverse().map((e) => ({
                id: `${e.at}${e.kind}`,
                title: t(`ap.event.${e.kind}` as Key),
                time: e.at,
              }))}
            />
          </Widget>
          {a.open ? (
            <Button variant="destructive-outline" onClick={() => setConfirm(true)}>
              {t("ap.withdraw")}
            </Button>
          ) : null}
        </div>
      </div>
      {withdraw.error ? (
        <InlineAlert tone="danger" title={withdraw.error.title} live>
          {withdraw.error.why} {withdraw.error.next}
        </InlineAlert>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t("ap.withdraw_title")}
        consequence={t("ap.withdraw_body")}
        confirmLabel={t("ap.withdraw")}
        destructive
        loading={withdraw.busy}
        onConfirm={async () => {
          if (await withdraw.run()) {
            setConfirm(false);
            toast.toast({ title: t("ap.withdrawn_toast"), tone: "info" });
            r.reload();
          }
        }}
      />
    </div>
  );
}

export function AppealsEmpty() {
  const t = useT();
  return (
    <EmptyState
      illustration="portfolio"
      title={t("ap.filed.empty_title")}
      description={t("ap.filed.empty_body")}
    />
  );
}
