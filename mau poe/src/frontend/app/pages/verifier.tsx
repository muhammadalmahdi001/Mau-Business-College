import { useState } from "react";
import {
  Accordion,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  DateField,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  Select,
  StatusChip,
  Tabs,
  TextArea,
  TextField,
  Timeline,
  useToast,
  type Column,
} from "../design";
import { get, post } from "../api";
import { useAction, useBlobUrl, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { PersonCell, Pills, csvCell, downloadText, useAgo, useFmtDate } from "../staff-ui";
import type {
  ActionRow,
  RecurringModel,
  VerifyFinding,
  VerifyOverview,
  VerifyPortfolioModel,
  VerifyRow,
} from "../staff-models";

const ErrorBox = ({ e }: { e: { title: string; why: string; next: string } | null }) =>
  e ? (
    <InlineAlert tone="danger" title={e.title} live>
      {e.why} {e.next}
    </InlineAlert>
  ) : null;
const Kpi = ({ label, value, chip }: { label: string; value: string | number; chip: any }) => (
  <div className="poe-kpi">
    <span className="poe-kpi__label">{label}</span>
    <span className="poe-kpi__value">{value}</span>
    {chip}
  </div>
);
const STATE_CHIP = { to_verify: "waiting", verified: "accepted", returned: "returned" } as const;
const SEV_CHIP = { minor: "info", major: "waiting", critical: "returned" } as const;

/* ------------------------------------------------------------------ sampling dialog */
function SampleDialog({
  o,
  onClose,
  onDone,
}: {
  o: VerifyOverview;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [std, setStd] = useState(String(o.defaults.standardPct));
  const [fresh, setFresh] = useState(String(o.defaults.newAssessorPct));
  const [min, setMin] = useState(String(o.defaults.minPerAssessor));
  const [seed, setSeed] = useState(
    o.plan?.seed ?? `Q${Math.ceil((new Date().getMonth() + 1) / 3)}-${new Date().getFullYear()}`,
  );
  const [fresh2, setFresh2] = useState<string[]>([]);
  const act = useAction(async () =>
    post<{ selected: number }>("/verify/sample", {
      seed,
      standardPct: Number(std),
      newAssessorPct: Number(fresh),
      minPerAssessor: Number(min),
      newAssessorIds: fresh2,
    }),
  );
  const ok =
    seed.trim().length >= 4 &&
    Number(std) >= 0 &&
    Number(std) <= 100 &&
    Number(fresh) >= 0 &&
    Number(fresh) <= 100 &&
    Number(min) >= 1;
  const run = async () => {
    const r = await act.run();
    if (!r) return;
    toast({
      title: t("verify.sample.done"),
      message: t("verify.sample.done_msg", { count: r.selected }),
      tone: "success",
    });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("verify.sample.title")}
      description={t("verify.sample.purpose")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={run} loading={act.busy} disabled={!ok}>
            {t("verify.sample.confirm")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <div className="poe-grid-3">
          <TextField
            label={t("verify.sample.standard")}
            type="number"
            value={std}
            onChange={setStd}
            width="sm"
          />
          <TextField
            label={t("verify.sample.fresh")}
            type="number"
            value={fresh}
            onChange={setFresh}
            width="sm"
          />
          <TextField
            label={t("verify.sample.min")}
            type="number"
            value={min}
            onChange={setMin}
            width="sm"
          />
        </div>
        <TextField
          label={t("verify.sample.seed")}
          help={t("verify.sample.seed_help")}
          value={seed}
          onChange={setSeed}
        />
        <fieldset className="poe-fieldset">
          <legend>{t("verify.sample.new")}</legend>
          <p className="poe-muted">{t("verify.sample.new_help")}</p>
          <div className="poe-pills">
            {o.assessors.map((a) => (
              <button
                key={a.id}
                type="button"
                className={fresh2.includes(a.id) ? "is-on" : ""}
                aria-pressed={fresh2.includes(a.id)}
                onClick={() =>
                  setFresh2(
                    fresh2.includes(a.id) ? fresh2.filter((x) => x !== a.id) : [...fresh2, a.id],
                  )
                }
              >
                {a.name}
              </button>
            ))}
          </div>
        </fieldset>
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ overview */
export function VerifyOverviewPage() {
  const t = useT();
  const go = useNavigate();
  const ago = useAgo();
  const { toast } = useToast();
  const [tab, setTab] = useState<"to_verify" | "verified" | "returned" | "all">("to_verify");
  const [q, setQ] = useState("");
  const [draw, setDraw] = useState(false);
  const qs = new URLSearchParams({ tab });
  if (q.trim()) qs.set("q", q.trim());
  const r = useResource<VerifyOverview>(`/verify/overview?${qs}`);
  const rec = useResource<RecurringModel>("/verify/recurring");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const o = r.data;
  const k = o.kpis;
  const plan = o.plan;
  const exportCsv = async () => {
    const x = await get<VerifyOverview>("/verify/overview?tab=all");
    const lines = [
      ["Learner", "Assessor", "Decisions", "Risk", "Status", "Open findings"],
      ...x.rows.map((a) => [
        a.learner.name,
        a.assessor.name ?? "",
        a.decisions,
        a.risk,
        a.state,
        a.openFindings,
      ]),
    ];
    downloadText(
      `verification-${new Date().toISOString().slice(0, 10)}.csv`,
      "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\n"),
    );
    toast({ title: t("verify.exported"), tone: "success" });
  };
  const cols: Column<VerifyRow>[] = [
    {
      id: "learner",
      header: t("verify.col.learner"),
      primary: true,
      sortValue: (x) => x.learner.name,
      cell: (x) => <PersonCell name={x.learner.name} sub={x.portfolioId} />,
    },
    {
      id: "assessor",
      header: t("verify.col.assessor"),
      sortValue: (x) => x.assessor.name ?? "",
      cell: (x) => x.assessor.name ?? "—",
    },
    {
      id: "decisions",
      header: t("verify.col.decisions"),
      sortValue: (x) => x.decisions,
      cell: (x) => <span className="poe-numcell">{x.decisions}</span>,
    },
    {
      id: "risk",
      header: t("verify.col.risk"),
      cell: (x) => (
        <StatusChip
          type={x.risk === "high" ? "returned" : x.risk === "medium" ? "waiting" : "draft"}
          label={t(`verify.risk.${x.risk}` as Key)}
          size="sm"
        />
      ),
    },
    {
      id: "status",
      header: t("verify.col.status"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip type={STATE_CHIP[x.state]} label={t(`verify.state.${x.state}` as Key)} />
      ),
    },
    {
      id: "findings",
      header: t("verify.col.findings"),
      sortValue: (x) => x.openFindings,
      cell: (x) => <span className="poe-numcell">{x.openFindings}</span>,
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
            go(`/verify/${x.portfolioId}`);
          }}
        >
          {t("verify.open")}
        </Button>
      ),
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("verify.title")}
        display
        purpose={t("verify.purpose")}
        primaryAction={
          <span className="poe-row">
            <Button variant="secondary" leadingIcon="file" onClick={exportCsv}>
              {t("verify.export")}
            </Button>
            <Button variant="primary" onClick={() => setDraw(true)}>
              {t(plan ? "verify.plan.redraw" : "verify.plan.draw")}
            </Button>
          </span>
        }
      />
      <div className="poe-kpis">
        <Kpi
          label={t("verify.kpi.to_verify")}
          value={k.toVerify}
          chip={<StatusChip type="waiting" label={t("verify.kpi.in_sample")} />}
        />
        <Kpi
          label={t("verify.kpi.verified")}
          value={k.verified}
          chip={
            <StatusChip
              type="covered"
              label={`${k.returned} ${t("verify.state.returned").toLowerCase()}`}
            />
          }
        />
        <Kpi
          label={t("verify.kpi.findings")}
          value={k.openFindings}
          chip={
            <StatusChip
              type={k.openFindings ? "returned" : "covered"}
              label={k.openFindings ? t("verify.col.findings") : t("verify.kpi.no_findings")}
            />
          }
        />
        <Kpi
          label={t("verify.kpi.actions")}
          value={k.actionsOpen}
          chip={
            <StatusChip
              type={k.actionsOverdue ? "returned" : "covered"}
              label={
                k.actionsOverdue
                  ? t("verify.kpi.overdue_n", { count: k.actionsOverdue })
                  : t("verify.kpi.none_overdue")
              }
            />
          }
        />
      </div>
      <Card>
        <CardHeader
          title={t("verify.plan.title")}
          action={
            plan ? (
              <span className="poe-muted">{t("verify.plan.seed", { seed: plan.seed })}</span>
            ) : undefined
          }
        />
        <CardBody>
          {plan ? (
            <p>
              {t("verify.plan.summary", {
                selected: plan.selected,
                population: plan.population,
                standard: plan.standardPct,
                fresh: plan.newAssessorPct,
                when: ago(plan.at),
              })}
            </p>
          ) : (
            <div>
              <p>
                <b>{t("verify.plan.none")}</b>
              </p>
              <p className="poe-muted">{t("verify.plan.none_help")}</p>
            </div>
          )}
        </CardBody>
      </Card>
      {plan ? (
        <>
          <div className="poe-toolbar">
            <Pills
              value={tab}
              onChange={setTab}
              label={t("verify.caption")}
              items={[
                { id: "to_verify", label: t("verify.tab.to_verify"), count: o.counts.to_verify },
                { id: "verified", label: t("verify.tab.verified"), count: o.counts.verified },
                { id: "returned", label: t("verify.tab.returned"), count: o.counts.returned },
                { id: "all", label: t("verify.tab.all"), count: o.counts.all },
              ]}
            />
            <TextField
              label={t("verify.search")}
              hideLabel
              placeholder={t("verify.search")}
              type="search"
              value={q}
              onChange={setQ}
              width="md"
            />
          </div>
          <DataTable
            caption={t("verify.caption")}
            columns={cols}
            rows={o.rows}
            rowId={(x) => x.portfolioId}
            onRowOpen={(x) => go(`/verify/${x.portfolioId}`)}
            empty={{ title: t("verify.empty") }}
            loading={r.loading && !r.stale}
            pageSize={25}
          />
        </>
      ) : (
        <EmptyState
          illustration="tools"
          title={t("verify.empty_sample")}
          action={
            <Button variant="primary" onClick={() => setDraw(true)}>
              {t("verify.plan.draw")}
            </Button>
          }
        />
      )}
      <div className="poe-overview">
        <Card>
          <CardHeader title={t("verify.assessors.title")} />
          <CardBody>
            {o.assessors.length ? (
              <div className="poe-tablewrap">
                <table className="poe-mini">
                  <thead>
                    <tr>
                      <th>{t("verify.assessors.col.name")}</th>
                      <th>{t("verify.assessors.col.portfolios")}</th>
                      <th>{t("verify.assessors.col.sampled")}</th>
                      <th>{t("verify.assessors.col.competent")}</th>
                      <th>{t("verify.assessors.col.corrected")}</th>
                      <th>{t("verify.assessors.col.findings")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.assessors.map((a) => (
                      <tr key={a.id}>
                        <td>{a.name}</td>
                        <td className="poe-numcell">{a.population}</td>
                        <td className="poe-numcell">{a.sampled}</td>
                        <td className="poe-numcell">{a.competentPercent}%</td>
                        <td className="poe-numcell">{a.corrected}</td>
                        <td className="poe-numcell">{a.findings}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="poe-muted">{t("verify.assessors.empty")}</p>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("verify.recurring.title")} />
          <CardBody>
            {rec.data?.rows.length ? (
              <ul className="poe-attn">
                {rec.data.rows.map((x) => (
                  <li key={x.assessorId + x.category}>
                    <span style={{ display: "block", padding: "12px 0" }}>
                      {t("verify.recurring.row", {
                        name: x.name ?? x.assessorId,
                        category: t(`vp.category.${x.category}` as Key),
                        count: x.count,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="poe-muted">{t("verify.recurring.none")}</p>
            )}
          </CardBody>
        </Card>
      </div>
      {draw ? (
        <SampleDialog
          o={o}
          onClose={() => setDraw(false)}
          onDone={() => {
            r.reload();
            rec.reload();
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ one portfolio */
function Thumb({ link, alt }: { link: string | null; alt: string }) {
  const src = useBlobUrl(link);
  return (
    <div className="poe-evrow__pic" style={{ cursor: "default" }}>
      {src ? <img src={src} alt={alt} /> : <span>…</span>}
    </div>
  );
}

function FindingDialog({
  m,
  onClose,
  onDone,
}: {
  m: VerifyPortfolioModel;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const v = m.verification;
  const [kind, setKind] = useState("portfolio");
  const [subject, setSubject] = useState("");
  const [cat, setCat] = useState("rationale_weak");
  const [sev, setSev] = useState("minor");
  const [text, setText] = useState("");
  const subjects =
    kind === "decision"
      ? m.decisions.map((d) => ({
          value: d.id,
          label: `${m.units.flatMap((u) => u.criteria).find((c) => c.id === d.criterionId)?.code ?? ""} · ${d.outcome}`,
        }))
      : kind === "evidence"
        ? m.evidence.map((e) => ({ value: e.id, label: e.title }))
        : [];
  const act = useAction(async () =>
    post("/verify/portfolios/" + m.portfolio.id + "/findings", {
      subjectKind: kind,
      subjectId: kind === "portfolio" ? m.portfolio.id : subject,
      category: cat,
      severity: sev,
      description: text,
    }),
  );
  const ok = text.trim().length >= 30 && (kind === "portfolio" || !!subject);
  const save = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t("vp.finding.saved"), tone: "success" });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("vp.finding.title")}
      description={t("vp.finding.purpose")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={act.busy} disabled={!ok}>
            {t("vp.finding.save")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <Select
          label={t("vp.finding.about")}
          value={kind}
          onChange={(x) => {
            setKind(x);
            setSubject("");
          }}
          options={["portfolio", "decision", "evidence"].map((k) => ({
            value: k,
            label: t(`vp.finding.subject.${k}` as Key),
          }))}
          width="full"
        />
        {kind !== "portfolio" ? (
          <Select
            label={t(`vp.finding.subject.${kind}` as Key)}
            value={subject}
            onChange={setSubject}
            options={subjects}
            placeholder="—"
            width="full"
          />
        ) : null}
        <Select
          label={t("vp.finding.category")}
          value={cat}
          onChange={setCat}
          options={v.categories.map((c) => ({ value: c, label: t(`vp.category.${c}` as Key) }))}
          width="full"
        />
        <Select
          label={t("vp.finding.severity")}
          value={sev}
          onChange={setSev}
          options={v.severities.map((s) => ({ value: s, label: t(`vp.severity.${s}` as Key) }))}
          width="full"
        />
        <TextArea
          label={t("vp.finding.description")}
          help={t("vp.finding.description_help")}
          value={text}
          onChange={setText}
          rows={4}
          required
        />
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

function ActionDialog({
  m,
  f,
  onClose,
  onDone,
}: {
  m: VerifyPortfolioModel;
  f: VerifyFinding;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const sla = m.verification.slaDays[f.severity];
  const max = new Date(Date.now() + sla * 86400000).toISOString().slice(0, 10);
  const [what, setWhat] = useState("");
  const [who, setWho] = useState("");
  const [due, setDue] = useState(
    new Date(Date.now() + Math.min(sla, 14) * 86400000).toISOString().slice(0, 10),
  );
  const act = useAction(async () =>
    post("/verify/actions", { findingId: f.id, description: what, assigneeId: who, dueOn: due }),
  );
  const ok = what.trim().length >= 20 && !!who && !!due;
  const save = async () => {
    const r = await act.run();
    if (!r) return;
    toast({ title: t("act.new_saved"), tone: "success" });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("act.new_title")}
      description={t("act.new_purpose", { text: f.description.slice(0, 120) })}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={act.busy} disabled={!ok}>
            {t("act.new_save")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <TextArea
          label={t("act.new_what")}
          help={t("act.new_what_help")}
          value={what}
          onChange={setWhat}
          rows={3}
          required
        />
        <Select
          label={t("act.new_who")}
          value={who}
          onChange={setWho}
          options={m.verification.staff.map((s) => ({ value: s.id, label: s.name }))}
          placeholder={t("act.new_who_pick")}
          width="full"
        />
        <DateField label={t("act.new_due")} value={due} onChange={setDue} max={max} />
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

function VerdictDialog({
  id,
  mode,
  openN,
  onClose,
  onDone,
}: {
  id: string;
  mode: "approve" | "return";
  openN: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const need = mode === "return" || openN > 0;
  const act = useAction(async () =>
    post(`/verify/portfolios/${id}/decide`, { outcome: mode, reason }),
  );
  const save = async () => {
    const r = await act.run();
    if (!r) return;
    toast({
      title: t(mode === "approve" ? "vp.verdict.saved_approve" : "vp.verdict.saved_return"),
      tone: "success",
    });
    onDone();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(mode === "approve" ? "vp.verdict.dialog_approve" : "vp.verdict.dialog_return")}
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={save}
            loading={act.busy}
            disabled={need && reason.trim().length < 20}
          >
            {t(mode === "approve" ? "vp.verdict.confirm_approve" : "vp.verdict.confirm_return")}
          </Button>
        </>
      }
    >
      <div className="poe-stack-v">
        <TextArea
          label={t("vp.verdict.reason")}
          help={t("vp.verdict.reason_help")}
          value={reason}
          onChange={setReason}
          rows={3}
          required={need}
        />
        <ErrorBox e={act.error} />
      </div>
    </Dialog>
  );
}

export function VerifyPortfolioPage({ id }: { id: string }) {
  const t = useT();
  const go = useNavigate();
  const fmt = useFmtDate();
  const r = useResource<VerifyPortfolioModel>(`/verify/portfolios/${id}`);
  const [tab, setTab] = useState("decisions");
  const [dlg, setDlg] = useState<null | "finding" | "approve" | "return">(null);
  const [act, setAct] = useState<VerifyFinding | null>(null);
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const m = r.data;
  const v = m.verification;
  const label = (x: string) => m.outcomes.find((o) => o.value === x)?.label ?? x;
  const findingsTab = (
    <div className="poe-stack-v">
      <div>
        <Button variant="secondary" onClick={() => setDlg("finding")} disabled={!v.canDecide}>
          {t("vp.findings.add")}
        </Button>
      </div>
      {v.findings.length ? (
        v.findings.map((f) => {
          const acts = v.actions.filter((a) => a.finding?.id === f.id);
          return (
            <div className="poe-fbitem" key={f.id}>
              <div className="poe-chips">
                <StatusChip
                  type={SEV_CHIP[f.severity]}
                  label={t(`vp.sev.${f.severity}` as Key)}
                  size="sm"
                />
                <StatusChip
                  type={f.status === "open" ? "waiting" : "covered"}
                  label={t(`vp.finding.status.${f.status}` as Key)}
                  size="sm"
                />
                <span className="poe-muted">{t(`vp.category.${f.category}` as Key)}</span>
              </div>
              <p>{f.description}</p>
              <span className="poe-muted">
                {t("vp.findings.by", { who: f.by ?? "", when: fmt(f.at) })}
              </span>
              {acts.map((a) => (
                <div key={a.id} className="poe-muted">
                  • {a.title} — {a.owner.name} · {fmt(a.dueAt)} · {t(`act.state.${a.state}` as Key)}
                </div>
              ))}
              {f.status === "open" && v.canDecide ? (
                <div>
                  <Button size="S" variant="secondary" onClick={() => setAct(f)}>
                    {t("vp.findings.action")}
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })
      ) : (
        <EmptyState title={t("vp.findings.empty")} compact />
      )}
    </div>
  );
  const tabs = [
    {
      id: "decisions",
      label: t("vp.tab.decisions"),
      content: (
        <div className="poe-stack-v">
          <p className="poe-muted">{t("vp.original_note")}</p>
          {m.units.map((u) => (
            <Accordion
              key={u.id}
              items={[
                {
                  id: u.id,
                  title: `${(u.code ?? "").replace(/^U-?0*/, "Unit ")} · ${u.title}`,
                  content: (
                    <div>
                      {u.criteria.map((c) => (
                        <div className="poe-critrow" key={c.id}>
                          <span className="poe-critrow__code">{c.code}</span>
                          <span className="poe-critrow__text">
                            <span>{c.text}</span>
                            {c.decision ? (
                              <span className="poe-critrow__sub">{c.decision.rationale}</span>
                            ) : null}
                          </span>
                          {c.decision ? (
                            <span>
                              <StatusChip
                                type={
                                  m.outcomes.find((o) => o.value === c.decision!.outcome)?.competent
                                    ? "accepted"
                                    : "returned"
                                }
                                label={label(c.decision.outcome)}
                                size="sm"
                              />
                              <span className="poe-critrow__sub">
                                {" "}
                                {c.decision.decidedBy}
                                {c.decision.revision > 1
                                  ? ` · ${t("vp.decision.revision", { n: c.decision.revision - 1 })}`
                                  : ""}
                              </span>
                            </span>
                          ) : (
                            <span className="poe-muted">{t("vp.decision.none")}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          ))}
        </div>
      ),
    },
    {
      id: "evidence",
      label: t("vp.tab.evidence"),
      content: m.evidence.length ? (
        <div className="poe-evlist2">
          {m.evidence.map((e) => (
            <div className="poe-evrow" key={e.id}>
              {e.kind === "image" ? (
                <Thumb link={e.file} alt={e.altText ?? e.title} />
              ) : (
                <div className="poe-evrow__pic" style={{ cursor: "default" }}>
                  {e.kind}
                </div>
              )}
              <div className="poe-evrow__body">
                <h3 className="poe-evrow__title">{e.title}</h3>
                <div className="poe-chips">
                  {e.criteria.map((c) => (
                    <span className="poe-codechip" key={c.id}>
                      {c.code}
                    </span>
                  ))}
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
                </div>
                <span className="poe-evrow__meta">{fmt(e.collectedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title={t("vp.evidence.empty")} compact />
      ),
    },
    {
      id: "findings",
      label: `${t("vp.tab.findings")} (${v.findings.length})`,
      content: findingsTab,
    },
    {
      id: "history",
      label: t("vp.tab.history"),
      content: v.history.length ? (
        <Timeline
          items={v.history.map((h) => ({
            id: h.id,
            title: t("vp.history.row", {
              outcome: t(h.outcome === "approve" ? "vp.verdict.approve" : "vp.verdict.return"),
              who: h.by ?? "",
            }),
            time: fmt(h.at),
            description: h.reason ?? undefined,
          }))}
        />
      ) : (
        <p className="poe-muted">{t("vp.history.empty")}</p>
      ),
    },
  ];
  return (
    <div className="poe-page">
      <PageHeader
        title={t("vp.title", { name: m.portfolio.learner.name })}
        display
        purpose={t("vp.purpose", { assessor: m.portfolio.assessor.name ?? "—" })}
        secondaryActions={
          <RouteLink href="/" className="poe-textlink">
            {t("vp.back")}
          </RouteLink>
        }
        primaryAction={
          <StatusChip
            type={STATE_CHIP[v.state]}
            label={t("vp.verdict.current", { state: t(`verify.state.${v.state}` as Key) })}
          />
        }
      />
      {!v.independent ? <InlineAlert tone="warning">{t("vp.independence")}</InlineAlert> : null}
      <Card>
        <CardHeader title={t("vp.verdict.title")} />
        <CardBody>
          <div className="poe-rvhead">
            <span>
              {v.criticalOpen
                ? t("vp.verdict.critical")
                : v.openFindings
                  ? t("vp.verdict.open_findings", { count: v.openFindings })
                  : t("vp.verdict.clear")}
            </span>
            <span className="poe-row">
              <Button variant="secondary" onClick={() => setDlg("return")} disabled={!v.canDecide}>
                {t("vp.verdict.return")}
              </Button>
              <Button
                variant="primary"
                onClick={() => setDlg("approve")}
                disabled={!v.canDecide || v.criticalOpen > 0}
              >
                {t("vp.verdict.approve")}
              </Button>
            </span>
          </div>
        </CardBody>
      </Card>
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={t("verify.title")} />
      {dlg === "finding" ? (
        <FindingDialog m={m} onClose={() => setDlg(null)} onDone={r.reload} />
      ) : null}
      {dlg === "approve" || dlg === "return" ? (
        <VerdictDialog
          id={id}
          mode={dlg}
          openN={v.openFindings}
          onClose={() => setDlg(null)}
          onDone={() => {
            r.reload();
            go("/");
          }}
        />
      ) : null}
      {act ? <ActionDialog m={m} f={act} onClose={() => setAct(null)} onDone={r.reload} /> : null}
    </div>
  );
}
