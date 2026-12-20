import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DateField,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  StatusChip,
  TextField,
  Timeline,
  formatDate,
  useDesign,
  useToast,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import { FactList, Funnel, MetricTile, TileRow, Widget } from "../dash/widgets";
import type { PortfolioModel } from "../models";
import type { RplModel } from "./models";
import "./f4b.css";

/** Recognition of prior learning: ask for units to be recognised from what the learner already knows and has done. */
export function RplPage() {
  const t = useT();
  const r = useResource<RplModel>("/rpl");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  return (
    <div className="poe-page poe-f4b">
      <PageHeader title={t("rpl.title")} purpose={t("rpl.purpose")} />
      {r.data.claim ? (
        <Claim d={r.data} reload={r.reload} />
      ) : (
        <Declare d={r.data} reload={r.reload} />
      )}
    </div>
  );
}

function Declare({ d, reload }: { d: RplModel; reload: () => void }) {
  const t = useT();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const start = useAction(async () => post("/rpl", { unitIds: picked }));
  const go = async () => {
    if (await start.run()) {
      toast.toast({ title: t("rpl.declared"), tone: "success" });
      reload();
    }
  };
  return (
    <div className="poe-grid poe-grid--main-rev">
      <Card>
        <CardHeader title={t("rpl.declare.title")} />
        <CardBody>
          <p>{t("rpl.declare.body", { months: d.minMonths })}</p>
          <fieldset className="poe-f4b-checks">
            <legend>{t("rpl.declare.units")}</legend>
            {d.units.map((u) => (
              <Checkbox
                key={u.id}
                label={`${u.code} ${u.title}`}
                checked={picked.includes(u.id)}
                onChange={(on) =>
                  setPicked(on ? [...picked, u.id] : picked.filter((x) => x !== u.id))
                }
              />
            ))}
          </fieldset>
          {start.error ? (
            <InlineAlert tone="danger" title={start.error.title} live>
              {start.error.why} {start.error.next}
            </InlineAlert>
          ) : null}
          <Button
            variant="primary"
            onClick={go}
            loading={start.busy}
            disabled={!picked.length}
            disabledReason={t("rpl.declare.pick_unit")}
          >
            {t("rpl.declare.start")}
          </Button>
        </CardBody>
      </Card>
      <Widget title={t("rpl.how.title")} id="rpl-how">
        <ol className="poe-f4b-list">
          {(["declare", "experience", "evidence", "review", "decision"] as const).map((s) => (
            <li key={s}>{t(`rpl.how.${s}` as Key)}</li>
          ))}
        </ol>
      </Widget>
    </div>
  );
}

function Claim({ d, reload }: { d: RplModel; reload: () => void }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const c = d.claim!;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const advance = useAction(async (to: string) => post("/rpl/advance", { to }));
  const drop = useAction(async (id: string) => post(`/rpl/experience/${id}/remove`));
  const locked = c.stageIndex > 1;
  const months = d.eligibility?.months ?? 0;
  const stages = d.stages.slice(0, 6).map((s, i) => ({
    id: s,
    label: t(`rpl.stage.${s}` as Key),
    value: i <= c.stageIndex ? 1 : 0,
  }));

  const step = async (to: string) => {
    const res = await advance.run(to);
    if (res) {
      toast.toast({ title: t("rpl.advanced"), tone: "success" });
      reload();
    }
  };

  return (
    <div className="poe-stack-v">
      <TileRow>
        <MetricTile
          label={t("rpl.tile.stage")}
          value={t(`rpl.stage.${c.status}` as Key)}
          icon="layers"
          caption={t("rpl.tile.stage_caption", { n: c.stageIndex + 1, total: 6 })}
        />
        <MetricTile
          label={t("rpl.tile.experience")}
          value={`${months}`}
          icon="briefcase"
          tone={d.eligibility?.eligible ? "success" : "warning"}
          caption={t("rpl.tile.experience_caption", { needed: d.minMonths })}
          meter={Math.min(100, Math.round((months / Math.max(1, d.minMonths)) * 100))}
        />
        <MetricTile
          label={t("rpl.tile.covered")}
          value={`${d.criteriaCovered ?? 0}/${d.criteriaTotal ?? 0}`}
          icon="check-circle"
          caption={t("rpl.tile.covered_caption")}
          meter={
            d.criteriaTotal ? Math.round(((d.criteriaCovered ?? 0) / d.criteriaTotal) * 100) : 0
          }
        />
        <MetricTile
          label={t("rpl.tile.evidence")}
          value={d.evidence?.length ?? 0}
          icon="file"
          caption={t("rpl.tile.evidence_caption")}
        />
      </TileRow>

      {!d.eligibility?.eligible ? (
        <InlineAlert tone="warning" title={t("rpl.not_eligible")}>
          <ul className="poe-f4b-list">
            {(d.eligibility?.reasons ?? []).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </InlineAlert>
      ) : null}
      {advance.error ? (
        <InlineAlert tone="danger" title={advance.error.title} live>
          {advance.error.why} {advance.error.next}
        </InlineAlert>
      ) : null}

      <div className="poe-grid poe-grid--main-rev">
        <div className="poe-stack-v">
          <Widget
            title={t("rpl.exp.title")}
            id="rpl-exp"
            action={
              !locked ? (
                <Button
                  variant="secondary"
                  size="S"
                  leadingIcon="plus"
                  onClick={() => setAdding(true)}
                >
                  {t("rpl.exp.add")}
                </Button>
              ) : null
            }
            empty={
              d.experiences?.length
                ? null
                : { title: t("rpl.exp.empty_title"), description: t("rpl.exp.empty_body") }
            }
          >
            <ul className="poe-f4b-logs">
              {d.experiences?.map((e) => (
                <li key={e.id} className="poe-f4b-log">
                  <div className="poe-f4b-log__date">
                    <strong>{formatDate(`${e.from}T12:00:00Z`, locale, timeZone)}</strong>
                    <span>
                      {e.to
                        ? formatDate(`${e.to}T12:00:00Z`, locale, timeZone)
                        : t("rpl.exp.present")}
                    </span>
                  </div>
                  <div className="poe-f4b-log__body">
                    <p>
                      <strong>{e.role}</strong>, {e.employer}
                    </p>
                    <p className="poe-muted">
                      {t("rpl.exp.referee", { name: e.refereeName, contact: e.refereeContact })}
                    </p>
                  </div>
                  <div className="poe-f4b-log__side">
                    <StatusChip
                      type={e.refereeConfirmed ? "covered" : "waiting"}
                      label={e.refereeConfirmed ? t("rpl.exp.confirmed") : t("rpl.exp.unconfirmed")}
                    />
                    {!locked ? (
                      <Button variant="tertiary" size="S" onClick={() => setRemoving(e.id)}>
                        {t("rpl.exp.remove")}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Widget>
          <EvidenceBox d={d} locked={locked} reload={reload} />
        </div>
        <div className="poe-stack-v">
          <Widget title={t("rpl.progress.title")} id="rpl-progress">
            <Funnel
              stages={stages.map((s) => ({ id: s.id, label: s.label, value: s.value ? 1 : 0.2 }))}
              title={t("rpl.progress.chart")}
            />
            <div className="poe-f4b-actions">
              {c.status === "declared" ? (
                <Button
                  variant="primary"
                  onClick={() => step("evidence_gathering")}
                  loading={advance.busy}
                >
                  {t("rpl.action.start_gathering")}
                </Button>
              ) : null}
              {c.status === "evidence_gathering" ? (
                <Button
                  variant="primary"
                  onClick={() => step("evidence_review")}
                  loading={advance.busy}
                >
                  {t("rpl.action.hand_over")}
                </Button>
              ) : null}
              {c.stageIndex >= 2 ? <p className="poe-muted">{t("rpl.with_assessor")}</p> : null}
            </div>
          </Widget>
          <Widget title={t("rpl.units.title")} id="rpl-units">
            <FactList items={c.units.map((u) => ({ label: u.code, value: u.title }))} />
          </Widget>
          <Widget
            title={t("rpl.gaps.title")}
            id="rpl-gaps"
            empty={
              (d.gaps ?? []).length
                ? null
                : { title: t("rpl.gaps.none_title"), description: t("rpl.gaps.none_body") }
            }
          >
            <ul className="poe-f4b-list">
              {d.gaps?.map((g) => (
                <li key={g.criterionId}>
                  <strong>{g.code}</strong> {t(`rpl.gap.${g.gapType}` as Key)}
                </li>
              ))}
            </ul>
          </Widget>
          <Widget title={t("rpl.log.title")} id="rpl-log">
            <Timeline
              items={c.log.map((l) => ({
                id: l.at,
                title: t(`rpl.stage.${l.to}` as Key),
                time: l.at,
              }))}
            />
          </Widget>
        </div>
      </div>

      <ExperienceDialog
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={() => {
          setAdding(false);
          reload();
        }}
      />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t("rpl.exp.remove_title")}
        consequence={t("rpl.exp.remove_body")}
        confirmLabel={t("rpl.exp.remove")}
        destructive
        loading={drop.busy}
        onConfirm={async () => {
          if (removing && (await drop.run(removing))) {
            setRemoving(null);
            reload();
          }
        }}
      />
    </div>
  );
}

function EvidenceBox({ d, locked, reload }: { d: RplModel; locked: boolean; reload: () => void }) {
  const t = useT();
  const toast = useToast();
  const pool = useResource<PortfolioModel>("/portfolio");
  const [picked, setPicked] = useState<string[]>([]);
  const attach = useAction(async () => post("/rpl/evidence", { evidenceIds: picked }));
  const detach = useAction(async (id: string) => post(`/rpl/evidence/${id}/remove`));
  const attached = new Set((d.evidence ?? []).map((e) => e.id));
  const choices = (pool.data?.items ?? []).filter((i) => !attached.has(i.id));
  return (
    <Widget title={t("rpl.ev.title")} id="rpl-ev">
      {(d.evidence ?? []).length === 0 ? (
        <EmptyState
          compact
          illustration="portfolio"
          title={t("rpl.ev.empty_title")}
          description={t("rpl.ev.empty_body")}
        />
      ) : (
        <ul className="poe-f4b-logs">
          {d.evidence!.map((e) => (
            <li key={e.id} className="poe-f4b-log">
              <div className="poe-f4b-log__body">
                <p>{e.title}</p>
              </div>
              <div className="poe-f4b-log__side">
                {!locked ? (
                  <Button
                    variant="tertiary"
                    size="S"
                    loading={detach.busy}
                    onClick={async () => {
                      if (await detach.run(e.id)) reload();
                    }}
                  >
                    {t("rpl.ev.remove")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!locked && choices.length ? (
        <fieldset className="poe-f4b-checks">
          <legend>{t("rpl.ev.choose")}</legend>
          {choices.map((i) => (
            <Checkbox
              key={i.id}
              label={i.title}
              checked={picked.includes(i.id)}
              onChange={(on) =>
                setPicked(on ? [...picked, i.id] : picked.filter((x) => x !== i.id))
              }
            />
          ))}
          {attach.error ? (
            <InlineAlert tone="danger" title={attach.error.title} live>
              {attach.error.why} {attach.error.next}
            </InlineAlert>
          ) : null}
          <Button
            variant="secondary"
            disabled={!picked.length}
            loading={attach.busy}
            onClick={async () => {
              if (await attach.run()) {
                setPicked([]);
                toast.toast({ title: t("rpl.ev.attached"), tone: "success" });
                reload();
              }
            }}
          >
            {t("rpl.ev.attach")}
          </Button>
        </fieldset>
      ) : null}
    </Widget>
  );
}

function ExperienceDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const empty = { employer: "", role: "", from: "", to: "", refereeName: "", refereeContact: "" };
  const [f, setF] = useState(empty);
  const save = useAction(async () => post("/rpl/experience", { ...f, to: f.to || undefined }));
  const go = async () => {
    if (await save.run()) {
      setF(empty);
      onSaved();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("rpl.exp.add")}
      description={t("rpl.exp.add_help")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={go} loading={save.busy}>
            {t("rpl.exp.save")}
          </Button>
        </>
      }
    >
      <div className="poe-f4b-form">
        <TextField
          label={t("rpl.exp.employer")}
          value={f.employer}
          onChange={(v) => setF({ ...f, employer: v })}
          required
        />
        <TextField
          label={t("rpl.exp.role")}
          value={f.role}
          onChange={(v) => setF({ ...f, role: v })}
          required
        />
        <div className="poe-f4b-form__row">
          <DateField
            label={t("rpl.exp.from")}
            value={f.from}
            onChange={(v) => setF({ ...f, from: v })}
            required
          />
          <DateField
            label={t("rpl.exp.to")}
            help={t("rpl.exp.to_help")}
            value={f.to}
            onChange={(v) => setF({ ...f, to: v })}
            optional
          />
        </div>
        <TextField
          label={t("rpl.exp.referee_name")}
          value={f.refereeName}
          onChange={(v) => setF({ ...f, refereeName: v })}
          required
        />
        <TextField
          label={t("rpl.exp.referee_contact")}
          help={t("rpl.exp.referee_help")}
          value={f.refereeContact}
          onChange={(v) => setF({ ...f, refereeContact: v })}
          required
        />
        {save.error ? (
          <InlineAlert tone="danger" title={save.error.title} live>
            {save.error.why} {save.error.next}
          </InlineAlert>
        ) : null}
      </div>
    </Dialog>
  );
}
