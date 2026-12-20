import { useState } from "react";
import {
  Button,
  DataTable,
  Dialog,
  InlineAlert,
  PageHeader,
  RadioGroup,
  StatusChip,
  TextArea,
  formatDate,
  useDesign,
  useToast,
  type Column,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import { ColumnChart, MetricTile, SegmentedDonut, TileRow, Widget } from "../dash/widgets";
import { APPEAL_CHIP } from "./AppealsPage";
import type { AppealQueueModel } from "./models";
import "./f4b.css";

type Row = AppealQueueModel["items"][number];

/** Appeals waiting for a reviewer. A person who made the original decision cannot take or decide the appeal. */
export function AppealQueuePage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const r = useResource<AppealQueueModel>("/appeals/queue");
  const [deciding, setDeciding] = useState<string | null>(null);
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const take = useAction(async (id: string) => post(`/appeals/${id}/take`));
  const decide = useAction(async () => post(`/appeals/${deciding}/decide`, { outcome, note }));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const ageBuckets = [
    {
      label: t("apq.age.0_3"),
      value: d.items.filter(
        (i) =>
          i.status !== "upheld" &&
          i.status !== "not_upheld" &&
          i.status !== "withdrawn" &&
          i.daysOpen <= 3,
      ).length,
    },
    {
      label: t("apq.age.4_7"),
      value: d.items.filter(
        (i) =>
          ["filed", "acknowledged", "under_review"].includes(i.status) &&
          i.daysOpen > 3 &&
          i.daysOpen <= 7,
      ).length,
    },
    {
      label: t("apq.age.8_plus"),
      value: d.items.filter(
        (i) => ["filed", "acknowledged", "under_review"].includes(i.status) && i.daysOpen > 7,
      ).length,
      highlight: true,
    },
  ];
  const cols: Column<Row>[] = [
    { id: "id", header: t("apq.col.id"), primary: true, cell: (x) => x.id, sortValue: (x) => x.id },
    {
      id: "filed",
      header: t("apq.col.filed"),
      cell: (x) => formatDate(x.filedAt, locale, timeZone),
      sortValue: (x) => x.filedAt,
    },
    {
      id: "age",
      header: t("apq.col.age"),
      showOnPhone: true,
      align: "end",
      cell: (x) => t("ap.days_open", { count: x.daysOpen }),
      sortValue: (x) => x.daysOpen,
    },
    {
      id: "grounds",
      header: t("apq.col.grounds"),
      cell: (x) => x.grounds.map((g) => t(`ap.ground.${g}` as Key)).join(", "),
    },
    {
      id: "status",
      header: t("apq.col.status"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip type={APPEAL_CHIP[x.status]} label={t(`ap.status.${x.status}` as Key)} />
      ),
    },
    {
      id: "act",
      header: "",
      cell: (x) =>
        ["filed", "acknowledged", "under_review"].includes(x.status) ? (
          x.conflicted ? (
            <span className="poe-muted">{t("apq.conflicted")}</span>
          ) : (
            <span className="poe-f4b-actions">
              {x.status !== "under_review" ? (
                <Button
                  size="S"
                  variant="secondary"
                  loading={take.busy}
                  onClick={async () => {
                    if (await take.run(x.id)) r.reload();
                  }}
                >
                  {t("apq.take")}
                </Button>
              ) : null}
              {x.status === "under_review" && x.reviewerId ? (
                <Button
                  size="S"
                  variant="primary"
                  onClick={() => {
                    setOutcome("");
                    setNote("");
                    setDeciding(x.id);
                  }}
                >
                  {t("apq.decide")}
                </Button>
              ) : null}
            </span>
          )
        ) : null,
    },
  ];
  return (
    <div className="poe-page poe-f4b">
      <PageHeader title={t("apq.title")} purpose={t("apq.purpose")} />
      <TileRow>
        <MetricTile
          label={t("apq.tile.open")}
          value={d.open}
          icon="flag"
          tone={d.open ? "warning" : "success"}
          caption={t("apq.tile.open_caption")}
        />
        <MetricTile
          label={t("apq.tile.decided")}
          value={d.decided}
          icon="check-circle"
          caption={t("apq.tile.decided_caption")}
        />
        <MetricTile
          label={t("apq.tile.upheld")}
          value={d.items.filter((i) => i.status === "upheld").length}
          icon="document-check"
          caption={t("apq.tile.upheld_caption")}
        />
      </TileRow>
      {take.error ? (
        <InlineAlert tone="danger" title={take.error.title} live>
          {take.error.why} {take.error.next}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("apq.list")}
          id="apq-list"
          empty={
            d.items.length
              ? null
              : { title: t("apq.empty_title"), description: t("apq.empty_body") }
          }
        >
          <DataTable
            caption={t("apq.list")}
            columns={cols}
            rows={d.items}
            rowId={(x) => x.id}
            pageSize={15}
          />
        </Widget>
        <div className="poe-stack-v">
          <Widget title={t("apq.age.title")} id="apq-age">
            <ColumnChart
              data={ageBuckets}
              title={t("apq.age.alt")}
              valueLabel={t("apq.tile.open")}
              height={130}
            />
          </Widget>
          <Widget title={t("apq.outcomes.title")} id="apq-outcomes">
            <SegmentedDonut
              title={t("apq.outcomes.alt")}
              centre={d.decided}
              centreCaption={t("apq.tile.decided_caption")}
              parts={[
                {
                  label: t("ap.status.upheld"),
                  value: d.items.filter((i) => i.status === "upheld").length,
                  tone: "success",
                },
                {
                  label: t("ap.status.not_upheld"),
                  value: d.items.filter((i) => i.status === "not_upheld").length,
                  tone: "neutral",
                },
                { label: t("apq.tile.open"), value: d.open, tone: "warning" },
              ]}
            />
          </Widget>
        </div>
      </div>
      <Dialog
        open={!!deciding}
        onClose={() => setDeciding(null)}
        title={t("apq.decide_title")}
        description={t("apq.decide_help")}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setDeciding(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              loading={decide.busy}
              disabled={!outcome}
              onClick={async () => {
                if (await decide.run()) {
                  setDeciding(null);
                  toast.toast({ title: t("apq.decided_toast"), tone: "success" });
                  r.reload();
                }
              }}
            >
              {t("apq.record")}
            </Button>
          </>
        }
      >
        <div className="poe-f4b-form">
          <RadioGroup
            legend={t("apq.outcome")}
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: "upheld", label: t("ap.status.upheld") },
              { value: "not_upheld", label: t("ap.status.not_upheld") },
            ]}
          />
          <TextArea
            label={t("apq.reasons")}
            help={t("apq.reasons_help")}
            value={note}
            onChange={setNote}
            rows={5}
            maxLength={2000}
          />
          {decide.error ? (
            <InlineAlert tone="danger" title={decide.error.title} live>
              {decide.error.why} {decide.error.next}
            </InlineAlert>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
