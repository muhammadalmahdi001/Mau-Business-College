// A64 VBL — connecting the portal to the Virtual Business Lab and mapping its work onto college units, marks, outcomes and rubrics.
// Real routes (under /integration/v1): GET|PUT /lab-config, GET /health, GET /dashboard, GET|POST /courses, DELETE /courses/:unitId,
// GET|POST /gradebook-mapping, DELETE /gradebook-mapping/:unitId, GET|POST /competency-mapping, DELETE /competency-mapping/:id,
// GET|POST /rubric-mapping, DELETE /rubric-mapping/:id, GET /lookups/units, GET /lookups/units/:unitId.
import { useEffect, useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { FactList } from "../ui61";
import { NumBox, Section, Stat, Stats, whole } from "../ui62";
import { UnitPick, useAdminUnits, useUnitDetail } from "./vblShared";
import { V } from "./vblRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function ConnectionPanel() {
  const cfg = useGet<unknown>(V.getLabConfig);
  const health = useGet<unknown>(V.getHealth);
  const dash = useGet<unknown>(V.getDashboard);
  const act = useAction(() => {
    cfg.reload();
    health.reload();
  });
  const [url, setUrl] = useState("");
  const [touched, setTouched] = useState(false);
  const c = rec(cfg.data);
  useEffect(() => {
    if (!touched) setUrl(str(c.url));
  }, [c.url, touched]);
  const trimmed = url.trim();
  const problem =
    trimmed && !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(trimmed)
      ? "Type the full address, starting with https://."
      : trimmed.length > 300
        ? "The address is too long."
        : "";
  const secrets = rec(c.secretsConfigured);
  const d = rec(dash.data);
  const counts = rec(d.eventCounts);
  const out = rec(counts.PORTAL_TO_VBL);
  const inn = rec(counts.VBL_TO_PORTAL);
  return (
    <div className="space-y-4">
      <Banner>
        The Virtual Business Lab is the practice environment where learners run simulated
        businesses. Here you tell the portal where the Lab is, check that the link is healthy, and see
        how much is waiting to be sent.
      </Banner>
      <Loaded q={dash}>
        {() => (
          <Stats>
            <Stat label="Learners linked" value={num(d.studentsMapped)} />
            <Stat label="Staff linked" value={num(d.staffMapped)} />
            <Stat label="Units linked" value={num(d.unitsMapped)} />
            <Stat
              label="Waiting to send"
              value={num(out.PENDING) + num(out.FAILED)}
              tone={num(out.PENDING) + num(out.FAILED) ? "warn" : "ok"}
            />
            <Stat
              label="Failed for good"
              value={num(out.DEAD_LETTER)}
              tone={num(out.DEAD_LETTER) ? "danger" : "ok"}
            />
            <Stat label="Received from the Lab" value={num(inn.RECEIVED)} />
          </Stats>
        )}
      </Loaded>
      <Section title="Is the link healthy?">
        <Loaded q={health}>
          {() => (
            <div className="space-y-2">
              <State
                tone={
                  bool(rec(health.data).ok ?? rec(health.data).healthy) ||
                  str(rec(health.data).status) === "ok"
                    ? "ok"
                    : "warn"
                }
              >
                {str(rec(health.data).message ?? rec(health.data).summary) ||
                  (str(rec(health.data).status) === "ok"
                    ? "The Lab link is working."
                    : "See the details below.")}
              </State>
              <FactList data={health.data} skip={["message", "summary"]} />
            </div>
          )}
        </Loaded>
        <Go quiet onClick={health.reload}>
          Check again
        </Go>
      </Section>
      <Loaded q={cfg}>
        {() => (
          <div className="space-y-4">
            <Tally
              items={[
                {
                  k: "Address in use",
                  v: str(c.url, "None set"),
                  tone: str(c.url) ? "ok" : "warn",
                },
                {
                  k: "Comes from",
                  v:
                    str(c.source) === "database" || str(c.source) === "setting"
                      ? "This screen"
                      : str(c.source, "—"),
                },
                {
                  k: "Webhook secret",
                  v: bool(secrets.webhookSecret) ? "Set on the server" : "Missing",
                  tone: bool(secrets.webhookSecret) ? "ok" : "danger",
                },
                {
                  k: "Sign in secret",
                  v: bool(secrets.ssoSecret) ? "Set on the server" : "Missing",
                  tone: bool(secrets.ssoSecret) ? "ok" : "danger",
                },
              ]}
            />
            <FormCard
              title="Where is the Lab?"
              submit="Save the address"
              busy={act.busy}
              msg={act.msg}
              err={act.err}
              disabled={!!problem}
              onSubmit={() =>
                act.run(
                  V.putLabConfig,
                  "PUT",
                  { baseUrl: trimmed || null },
                  trimmed
                    ? "Address saved."
                    : "Address cleared. The server setting is used instead.",
                )
              }
            >
              {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
              <Field
                label="Lab web address"
                value={url}
                onChange={(v) => {
                  setTouched(true);
                  setUrl(v);
                }}
                placeholder="https://lab.example.org"
                hint="Leave empty to use the address set on the server. In production the address must be secure (https)."
              />
            </FormCard>
          </div>
        )}
      </Loaded>
    </div>
  );
}

export function UnitLinksPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(V.getCourses, [n]);
  const { units, busy, err } = useAdminUnits();
  const act = useAction(() => setN((x) => x + 1));
  const [unitId, setUnitId] = useState("");
  const [programme, setProgramme] = useState("");
  const [cohort, setCohort] = useState("");
  const [code, setCode] = useState("");
  const [enabled, setEnabled] = useState(true);
  const rows = rowsOf(list.data, "items", "courses", "mappings");
  const linked = new Set(rows.map((r) => str(r.unitId)));
  const nameOf = (id: string) => units.find((u) => u.id === id)?.label ?? id.slice(0, 8);
  const problem = !unitId
    ? "Choose the unit."
    : programme.length > 80 || cohort.length > 80 || code.length > 80
      ? "Lab codes are at most 80 letters each."
      : "";
  return (
    <div className="space-y-4">
      <Banner>
        Link a college unit to its place in the Lab. Learners enrolled on a linked unit can open the
        Lab from the portal and their results come back here. Unlink a unit to stop sending its
        learners.
      </Banner>
      <FormCard
        title="Link or change a unit"
        submit="Save the link"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            V.postCourses,
            "POST",
            {
              unitId,
              ...(programme.trim() ? { labProgrammeId: programme.trim() } : {}),
              ...(cohort.trim() ? { labCohortId: cohort.trim() } : {}),
              ...(code.trim() ? { labCourseCode: code.trim() } : {}),
              vblEnabled: enabled,
            },
            "Unit saved.",
          );
          if (ok) {
            setUnitId("");
            setProgramme("");
            setCohort("");
            setCode("");
            setEnabled(true);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <UnitPick units={units} busy={busy} err={err} value={unitId} onChange={setUnitId} />
        {unitId && linked.has(unitId) && (
          <p className="text-xs text-ink/60">
            This unit is already linked. Saving changes its settings.
          </p>
        )}
        <Field
          label="Lab programme code (optional)"
          value={programme}
          onChange={setProgramme}
          max={80}
        />
        <Field label="Lab cohort code (optional)" value={cohort} onChange={setCohort} max={80} />
        <Field label="Lab course code (optional)" value={code} onChange={setCode} max={80} />
        <Check label="Lab is switched on for this unit" checked={enabled} onChange={setEnabled} />
      </FormCard>
      <Section title={`Linked units (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No unit is linked to the Lab yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.unitId)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{nameOf(str(r.unitId))}</span>
                      <span className="block text-xs text-ink/60">
                        {[
                          str(r.labProgrammeId) && `programme ${str(r.labProgrammeId)}`,
                          str(r.labCohortId) && `cohort ${str(r.labCohortId)}`,
                          str(r.labCourseCode) && `course ${str(r.labCourseCode)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No Lab codes set"}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={bool(r.vblEnabled) ? "active" : "off"} />
                      <TwoStep
                        label="Unlink"
                        sure="Yes, unlink"
                        danger
                        onYes={() =>
                          void act.run(
                            V.deleteCourses(str(r.unitId)),
                            "DELETE",
                            undefined,
                            "Unit unlinked.",
                          )
                        }
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function MarksMappingPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(V.getGradebookMapping, [n]);
  const { units, busy, err } = useAdminUnits();
  const [unitId, setUnitId] = useState("");
  const detail = useUnitDetail(unitId);
  const act = useAction(() => setN((x) => x + 1));
  const [assessmentId, setAssessmentId] = useState("");
  const [yes, setYes] = useState("100");
  const [no, setNo] = useState("0");
  const [note, setNote] = useState("");
  const y = whole(yes);
  const x = whole(no);
  const problem = !unitId
    ? "Choose the unit."
    : !assessmentId
      ? "Choose the assessment the Lab result is recorded against."
      : y === null || y < 0 || y > 100 || x === null || x < 0 || x > 100
        ? "Both scores are whole numbers from 0 to 100."
        : x >= y
          ? "“Competent” must score more than “not yet competent”."
          : note.length > 300
            ? "The note is too long."
            : "";
  const rows = rowsOf(list.data, "items", "mappings");
  const nameOf = (id: string) => units.find((u) => u.id === id)?.label ?? id.slice(0, 8);
  return (
    <div className="space-y-4">
      <Banner>
        When a trainer approves a Lab result, the portal records a mark in the gradebook. Say which
        assessment gets that mark, and what percentage a “competent” and a “not yet competent”
        result are worth.
      </Banner>
      <FormCard
        title="Map a unit to a gradebook assessment"
        submit="Save the mapping"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            V.postGradebookMapping,
            "POST",
            {
              unitId,
              assessmentId,
              competentScorePercent: y,
              notYetCompetentScorePercent: x,
              ...(note.trim() ? { rubricNote: note.trim() } : {}),
            },
            "Mapping saved.",
          );
          if (ok) {
            setAssessmentId("");
            setNote("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <UnitPick
          units={units}
          busy={busy}
          err={err}
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setAssessmentId("");
          }}
        />
        {unitId && (
          <Select
            label="Assessment that receives the mark"
            value={assessmentId}
            onChange={setAssessmentId}
            options={detail.assessments.map((a) => ({
              id: a.id,
              label: `${a.title}${a.totalMarks ? ` (out of ${a.totalMarks})` : ""}`,
            }))}
            none={detail.busy ? "Loading…" : "Choose an assessment…"}
          />
        )}
        <NumBox
          label="A “competent” result is worth"
          value={yes}
          onChange={setYes}
          min={0}
          max={100}
          suffix="%"
        />
        <NumBox
          label="A “not yet competent” result is worth"
          value={no}
          onChange={setNo}
          min={0}
          max={100}
          suffix="%"
        />
        <Field label="Note for markers (optional)" value={note} onChange={setNote} max={300} />
      </FormCard>
      <Section title={`Current mappings (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No unit has a gradebook mapping yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.unitId)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{nameOf(str(r.unitId))}</span>
                      <span className="block text-xs text-ink/60">
                        Competent {num(r.competentScorePercent)}% · Not yet competent{" "}
                        {num(r.notYetCompetentScorePercent)}%
                      </span>
                    </span>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove it"
                      danger
                      onYes={() =>
                        void act.run(
                          V.deleteGradebookMapping(str(r.unitId)),
                          "DELETE",
                          undefined,
                          "Mapping removed.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function OutcomeMappingPanel() {
  const [n, setN] = useState(0);
  const [filter, setFilter] = useState("");
  const list = useGet<unknown>(
    `${V.getCompetencyMapping}${filter ? `?unitId=${encodeURIComponent(filter)}` : ""}`,
    [n, filter],
  );
  const { units, busy, err } = useAdminUnits();
  const [unitId, setUnitId] = useState("");
  const detail = useUnitDetail(unitId);
  const act = useAction(() => setN((x) => x + 1));
  const [labCode, setLabCode] = useState("");
  const [outcomeId, setOutcomeId] = useState("");
  const rows = rowsOf(list.data, "items", "mappings");
  const problem = !unitId
    ? "Choose the unit."
    : !labCode.trim()
      ? "Type the Lab’s competency code."
      : !outcomeId
        ? "Choose the learning outcome it proves."
        : "";
  const outcomeLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of detail.outcomes) m.set(o.id, `${o.code} — ${o.description}`);
    return m;
  }, [detail.outcomes]);
  return (
    <div className="space-y-4">
      <Banner>
        Each competency the Lab reports can prove one of the unit’s learning outcomes. Map them so
        an approved Lab result ticks off the outcome for the learner.
      </Banner>
      <FormCard
        title="Map a Lab competency to a learning outcome"
        submit="Save the mapping"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            V.postCompetencyMapping,
            "POST",
            { unitId, labCompetencyCode: labCode.trim(), learningOutcomeId: outcomeId },
            "Mapping saved.",
          );
          if (ok) {
            setLabCode("");
            setOutcomeId("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <UnitPick
          units={units}
          busy={busy}
          err={err}
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setOutcomeId("");
          }}
        />
        {unitId && (
          <Select
            label="Learning outcome"
            value={outcomeId}
            onChange={setOutcomeId}
            options={detail.outcomes.map((o) => ({
              id: o.id,
              label: `${o.code} — ${o.description}`.slice(0, 110),
            }))}
            none={detail.busy ? "Loading…" : "Choose an outcome…"}
          />
        )}
        <Field
          label="The Lab’s competency code"
          value={labCode}
          onChange={setLabCode}
          hint="Copy it exactly as the Lab shows it."
        />
      </FormCard>
      <Section title="Current mappings">
        <Select
          label="Show"
          value={filter}
          onChange={setFilter}
          options={units.map((u) => ({ id: u.id, label: u.label }))}
          none="All units"
        />
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No competency is mapped{filter ? " for this unit" : ""}.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <span className="font-medium">{str(r.labCompetencyCode)}</span>
                      <span className="block text-xs text-ink/60">
                        {units.find((u) => u.id === str(r.unitId))?.label ?? "Unit"} →{" "}
                        {outcomeLabel.get(str(r.learningOutcomeId)) ??
                          str(rec(r.learningOutcome).code ?? r.learningOutcomeId)}
                      </span>
                    </span>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove it"
                      danger
                      onYes={() =>
                        void act.run(
                          V.deleteCompetencyMapping(str(r.id)),
                          "DELETE",
                          undefined,
                          "Mapping removed.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function RubricMappingPanel() {
  const [n, setN] = useState(0);
  const [filter, setFilter] = useState("");
  const list = useGet<unknown>(
    `${V.getRubricMapping}${filter ? `?unitId=${encodeURIComponent(filter)}` : ""}`,
    [n, filter],
  );
  const { units, busy, err } = useAdminUnits();
  const [unitId, setUnitId] = useState("");
  const detail = useUnitDetail(unitId);
  const gradebook = useGet<unknown>(V.getGradebookMapping);
  const act = useAction(() => setN((x) => x + 1));
  const [labCrit, setLabCrit] = useState("");
  const [crit, setCrit] = useState("");
  const mapped = rowsOf(gradebook.data, "items", "mappings").find((g) => str(g.unitId) === unitId);
  const assessment = detail.assessments.find((a) => a.id === str(mapped?.assessmentId));
  const rows = rowsOf(list.data, "items", "mappings");
  const problem = !unitId
    ? "Choose the unit."
    : !mapped
      ? "This unit needs a gradebook mapping first (see Marks tab)."
      : !labCrit.trim()
        ? "Type the Lab’s criterion code."
        : !crit
          ? "Choose the rubric criterion."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Match each criterion the Lab scores to a criterion in the assessment’s rubric, so the rubric
        on the learner’s result is filled in line by line. This needs a gradebook mapping for the
        unit first.
      </Banner>
      <FormCard
        title="Match a Lab criterion to a rubric criterion"
        submit="Save the match"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            V.postRubricMapping,
            "POST",
            { unitId, labCriterionCode: labCrit.trim(), rubricCriterionName: crit },
            "Match saved.",
          );
          if (ok) {
            setLabCrit("");
            setCrit("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <UnitPick
          units={units}
          busy={busy}
          err={err}
          value={unitId}
          onChange={(v) => {
            setUnitId(v);
            setCrit("");
          }}
        />
        {unitId && mapped && (
          <>
            <p className="text-sm">
              Assessment: <strong>{assessment?.title ?? "mapped assessment"}</strong>
            </p>
            <Select
              label="Rubric criterion"
              value={crit}
              onChange={setCrit}
              options={(assessment?.criteria ?? []).map((c) => ({ id: c, label: c }))}
              none={
                (assessment?.criteria ?? []).length
                  ? "Choose a criterion…"
                  : "This rubric has no criteria"
              }
            />
            <Field label="The Lab’s criterion code" value={labCrit} onChange={setLabCrit} />
          </>
        )}
      </FormCard>
      <Section title="Current matches">
        <Select
          label="Show"
          value={filter}
          onChange={setFilter}
          options={units.map((u) => ({ id: u.id, label: u.label }))}
          none="All units"
        />
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No criterion is matched.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {str(r.labCriterionCode)} → <strong>{str(r.rubricCriterionName)}</strong>
                      <span className="block text-xs text-ink/60">
                        {units.find((u) => u.id === str(r.unitId))?.label ?? "Unit"} ·{" "}
                        {stamp(str(r.createdAt))}
                      </span>
                    </span>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove it"
                      danger
                      onYes={() =>
                        void act.run(
                          V.deleteRubricMapping(str(r.id)),
                          "DELETE",
                          undefined,
                          "Match removed.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
