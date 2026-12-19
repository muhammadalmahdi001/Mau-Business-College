// A62 REL — running releases safely: staged rollouts, maintenance windows, dependency upgrades and incident rollbacks.
// Real routes (under /registry-rel41): POST /rollouts, POST /rollouts/:id/advance, POST /rollouts/:id/halt, POST /rollouts/:id/resume,
// GET /maintenance/conflicts, POST /maintenance, POST /maintenance/:id/cancel, POST /maintenance/:id/close, GET /downtime/upcoming, GET /downtime/:id/log,
// GET /dependencies/summary, POST /dependencies/ingest, POST /dependencies/:id/move,
// POST /incident-rollbacks, POST /incident-rollbacks/:id/approve, /start, /verify, /complete, /failed.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter, TwoStep } from "../ui56";
import {
  Banner,
  DateTimeField,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, RowGrid, Select } from "../ui60";
import { AutoTable, iso } from "../ui61";
import { Section, Stat, Stats, useResult } from "../ui62";
import { B, ReleaseSelect, useReleases } from "./scope";

/* ---------- staged rollouts ---------- */

export function RolloutsPanel() {
  const { releases } = useReleases();
  const flags = useGet<unknown>("/registry-adm39/flag-admin");
  const [flag, setFlag] = useState("");
  const [rel, setRel] = useState("");
  const [stages, setStages] = useState("5, 25, 50, 100");
  const [id, setId] = useState("");
  const [why, setWhy] = useState("");
  const start = useResult<unknown>();
  const act = useAction();
  const list = stages
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
  const bad =
    !list.length ||
    list.some((n) => !Number.isFinite(n) || n < 1 || n > 100) ||
    list.some((n, i) => i > 0 && n <= list[i - 1]) ||
    list[list.length - 1] !== 100;
  const flagRows = asArr<Rec>(flags.data);
  const s = rec(start.data);
  const newId = str(s.id ?? s.rolloutId);
  const cur = id || newId;
  return (
    <div className="space-y-4">
      <FormCard
        title="Roll a feature out in steps"
        note="A feature reaches a small share of people first, then more, as long as nothing goes wrong. You move it to the next step yourself."
        submit="Start the rollout"
        busy={start.busy}
        err={start.err}
        disabled={!flag || bad}
        onSubmit={() =>
          void start.run(`${B}/rollouts`, "POST", {
            flagKey: flag,
            ...(rel ? { releaseId: rel } : {}),
            stages: list,
          })
        }
      >
        <Select
          label="Feature flag"
          value={flag}
          onChange={setFlag}
          options={flagRows.map((f) => ({ id: str(f.key), label: str(f.key) }))}
          none="Choose a flag"
        />
        <ReleaseSelect
          value={rel}
          onChange={setRel}
          releases={releases}
          label="Part of release (optional)"
        />
        <Field
          label="Steps (percent of people)"
          value={stages}
          onChange={setStages}
          hint="Rising numbers ending in 100, for example 5, 25, 50, 100."
        />
        {bad && <p className="text-xs text-red-700">Steps must rise and finish at 100.</p>}
        {newId && (
          <Banner tone="ok" title="Rollout started">
            Its code is <span className="font-mono">{newId}</span>. Use it below to move it along.
          </Banner>
        )}
        {list.length > 0 && !bad && (
          <div className="flex gap-1" aria-label="Rollout steps">
            {list.map((n) => (
              <span key={n} className="flex-1 border border-line bg-white py-1 text-center text-xs">
                {n}%
              </span>
            ))}
          </div>
        )}
      </FormCard>
      <Section
        title="Move a rollout"
        note="Advance to the next step, stop everything if something looks wrong, or carry on after a stop."
      >
        <Field label="Rollout code" value={cur} onChange={setId} max={60} />
        <Field label="Why stop it (needed to halt)" value={why} onChange={setWhy} max={300} />
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Next step"
            sure="Yes, advance"
            disabled={!cur}
            onYes={() =>
              void act.run(
                `${B}/rollouts/${cur}/advance`,
                "POST",
                undefined,
                "Moved to the next step.",
              )
            }
          />
          <TwoStep
            label="Stop it"
            danger
            sure="Yes, halt"
            disabled={!cur || why.trim().length < 5}
            onYes={() =>
              void act.run(
                `${B}/rollouts/${cur}/halt`,
                "POST",
                { reason: why.trim() },
                "Rollout halted.",
              )
            }
          />
          <TwoStep
            label="Carry on"
            sure="Yes, resume"
            disabled={!cur}
            onYes={() =>
              void act.run(`${B}/rollouts/${cur}/resume`, "POST", undefined, "Rollout resumed.")
            }
          />
        </div>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
    </div>
  );
}

/* ---------- maintenance ---------- */

export function MaintenanceWindowsPanel() {
  const [n, setN] = useState(0);
  const up = useGet<unknown>(`${B}/downtime/upcoming`, [n]);
  const [f, setF] = useState({
    startsAt: "",
    endsAt: "",
    kind: "planned" as "planned" | "emergency",
    reason: "",
    owner: "",
    rollbackNote: "",
  });
  const [scope, setScope] = useState<string[]>([]);
  const [ackc, setAckc] = useState(false);
  const [look, setLook] = useState<{ a: string; b: string } | null>(null);
  const conflicts = useGet<unknown>(
    look
      ? `${B}/maintenance/conflicts?startsAt=${encodeURIComponent(look.a)}&endsAt=${encodeURIComponent(look.b)}`
      : null,
    [look?.a, look?.b],
  );
  const [logId, setLogId] = useState("");
  const log = useGet<unknown>(logId ? `${B}/downtime/${logId}/log` : null, [logId]);
  const [close, setClose] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(up.data).windows ?? up.data);
  const s = f.startsAt ? new Date(f.startsAt).getTime() : NaN,
    e = f.endsAt ? new Date(f.endsAt).getTime() : NaN;
  const problem =
    !f.startsAt || !f.endsAt
      ? "Choose the start and end."
      : !(e > s)
        ? "The end must be after the start."
        : f.reason.trim().length < 10
          ? "Say why (at least 10 characters)."
          : f.owner.trim().length < 2
            ? "Name the person in charge."
            : f.kind === "planned" && s < Date.now()
              ? "A planned window must start in the future; use Emergency for work that cannot wait."
              : "";
  const c = asArr<Rec>(rec(conflicts.data).conflicts ?? conflicts.data);
  return (
    <div className="space-y-4">
      <FormCard
        title="Plan downtime"
        note="Tells everyone in advance. Planned work needs notice; emergency work can start at once but is flagged."
        submit="Schedule it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/maintenance`,
              "POST",
              {
                startsAt: iso(f.startsAt),
                endsAt: iso(f.endsAt),
                kind: f.kind,
                reason: f.reason.trim(),
                owner: f.owner.trim(),
                ...(scope.filter(Boolean).length ? { scope: scope.filter(Boolean) } : {}),
                ...(f.rollbackNote.trim() ? { rollbackNote: f.rollbackNote.trim() } : {}),
                ...(ackc ? { acknowledgeConflicts: true } : {}),
              },
              "Maintenance scheduled.",
            )
          )
            setF({ ...f, reason: "", rollbackNote: "" });
        }}
      >
        <Segmented
          name="Kind"
          value={f.kind}
          onChange={(v) => setF({ ...f, kind: v })}
          options={[
            { id: "planned", label: "Planned" },
            { id: "emergency", label: "Emergency" },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateTimeField
            label="Starts"
            value={f.startsAt}
            onChange={(v) => setF({ ...f, startsAt: v })}
          />
          <DateTimeField
            label="Ends"
            value={f.endsAt}
            onChange={(v) => setF({ ...f, endsAt: v })}
          />
        </div>
        <Field
          label="Why"
          area
          rows={2}
          value={f.reason}
          onChange={(v) => setF({ ...f, reason: v })}
          max={500}
        />
        <Field
          label="Person in charge"
          value={f.owner}
          onChange={(v) => setF({ ...f, owner: v })}
          max={120}
        />
        <LineList
          label="What will be affected"
          items={scope}
          onChange={setScope}
          max={20}
          addLabel="Add an area"
          placeholder="For example exams, sign-in"
        />
        <Field
          label="If it goes wrong (optional)"
          value={f.rollbackNote}
          onChange={(v) => setF({ ...f, rollbackNote: v })}
          max={500}
        />
        <Go
          quiet
          disabled={!(e > s)}
          onClick={() => setLook({ a: iso(f.startsAt) ?? "", b: iso(f.endsAt) ?? "" })}
        >
          Check for clashes first
        </Go>
        {look && (
          <Loaded q={conflicts}>
            {() =>
              c.length ? (
                <>
                  <Banner
                    tone="warn"
                    title={`${c.length} clash${c.length === 1 ? "" : "es"} with exams, deadlines or other work`}
                  >
                    <ul className="list-disc pl-5">
                      {c.map((x, i) => (
                        <li key={i}>
                          {str(x.title ?? x.name ?? x.reason)} ({when(str(x.startsAt))})
                        </li>
                      ))}
                    </ul>
                  </Banner>
                  <Check label="Schedule it anyway" checked={ackc} onChange={setAckc} />
                </>
              ) : (
                <Banner tone="ok" title="No clashes">
                  Nothing important is scheduled for then.
                </Banner>
              )
            }
          </Loaded>
        )}
        {problem && <p className="text-xs text-ink/60">{problem}</p>}
      </FormCard>
      <Section title="Coming up">
        <Loaded q={up}>
          {() => (
            <>
              <Field
                label="Closing note (needed to close a finished window)"
                value={close}
                onChange={setClose}
                max={500}
              />
              <ItemList
                rows={rows}
                empty="No downtime is planned."
                title={(r) => `${when(str(r.startsAt))} to ${when(str(r.endsAt))}`}
                status={(r) => `${str(r.kind)} · ${str(r.status)}`}
                tone={(r) => (str(r.kind) === "emergency" ? "danger" : undefined)}
                meta={(r) => [
                  { k: "Why", v: str(r.reason) },
                  { k: "In charge", v: str(r.owner) },
                  { k: "Affects", v: asArr<string>(r.scope).join(", ") },
                ]}
                actions={(r) => (
                  <span className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="min-h-[44px] text-sm text-navy underline"
                      onClick={() => setLogId(str(r.id))}
                    >
                      See its log
                    </button>
                    <TwoStep
                      label="Cancel"
                      danger
                      sure="Yes, cancel"
                      onYes={() =>
                        void act.run(
                          `${B}/maintenance/${str(r.id)}/cancel`,
                          "POST",
                          undefined,
                          "Window cancelled.",
                        )
                      }
                    />
                    <TwoStep
                      label="Close it"
                      sure="Yes, it is finished"
                      disabled={close.trim().length < 5}
                      onYes={() =>
                        void act.run(
                          `${B}/maintenance/${str(r.id)}/close`,
                          "POST",
                          { closingNote: close.trim() },
                          "Window closed.",
                        )
                      }
                    />
                  </span>
                )}
              />
            </>
          )}
        </Loaded>
      </Section>
      {logId && (
        <Section title="Log of this window">
          <Loaded q={log}>
            {() => (
              <AutoTable
                caption="Window log"
                rows={asArr<Rec>(log.data).map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
                only={["when", "event", "by", "note"]}
                empty="Nothing logged."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

/* ---------- dependencies ---------- */

export function UpgradesPanel() {
  const q = useGet<unknown>(`${B}/dependencies/summary`);
  const [area, setArea] = useState<"backend" | "frontend">("backend");
  const [rows, setRows] = useState<Record<string, string>[]>([
    { name: "", current: "", wanted: "", latest: "" },
  ]);
  const [adv, setAdv] = useState<string[]>([]);
  const ing = useAction(q.reload);
  const mv = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [to, setTo] = useState("testing");
  const [note, setNote] = useState("");
  const [pass, setPass] = useState(false);
  const d = rec(q.data);
  const items = asArr<Rec>(d.items ?? d.packages ?? d.dependencies);
  const outdated = Object.fromEntries(
    rows
      .filter((r) => r.name.trim())
      .map((r) => [
        r.name.trim(),
        {
          ...(r.current ? { current: r.current } : {}),
          ...(r.wanted ? { wanted: r.wanted } : {}),
          ...(r.latest ? { latest: r.latest } : {}),
        },
      ]),
  );
  return (
    <div className="space-y-4">
      <Section title="Upgrade status">
        <Loaded q={q}>
          {() => (
            <>
              <Stats>
                <Stat label="Waiting to upgrade" value={num(d.total, items.length)} />
                <Stat
                  label="With a security notice"
                  value={num(d.advisories)}
                  tone={num(d.advisories) ? "danger" : "ok"}
                />
                <Stat label="Core packages" value={num(d.core)} />
              </Stats>
              <ItemList
                rows={items}
                empty="Nothing is waiting to be upgraded."
                title={(r) => `${str(r.name)} ${str(r.current)} → ${str(r.latest ?? r.wanted)}`}
                status={(r) => str(r.state)}
                tone={(r) => (r.advisory === true ? "danger" : undefined)}
                meta={(r) => [
                  { k: "Area", v: words(str(r.area)) },
                  { k: "Core", v: r.core === true ? "yes, extra care" : "" },
                ]}
                body={(r) =>
                  open === str(r.id) ? (
                    <div className="mt-2 space-y-2 border-t border-line pt-2">
                      <Select
                        label="Move to"
                        value={to}
                        onChange={setTo}
                        options={["proposed", "testing", "approved", "applied", "rejected"].map(
                          (x) => ({ id: x, label: words(x) }),
                        )}
                      />
                      <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
                      <Check
                        label="The tests passed with the new version"
                        checked={pass}
                        onChange={setPass}
                      />
                      <Go
                        busy={mv.busy}
                        onClick={() =>
                          void mv
                            .run(
                              `${B}/dependencies/${str(r.id)}/move`,
                              "POST",
                              {
                                to,
                                ...(note.trim() ? { note: note.trim() } : {}),
                                testPassed: pass,
                              },
                              "Moved.",
                            )
                            .then(() => setOpen(""))
                        }
                      >
                        Move it
                      </Go>
                      {mv.err && (
                        <p role="alert" className="text-xs text-red-700">
                          {mv.err}
                        </p>
                      )}
                    </div>
                  ) : null
                }
                actions={(r) => (
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                  >
                    {open === str(r.id) ? "Close" : "Move it on"}
                  </button>
                )}
              />
            </>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Add the results of an outdated-packages check"
        note="Run npm outdated in the backend or frontend and enter the packages it lists."
        submit="Add them"
        busy={ing.busy}
        msg={ing.msg}
        err={ing.err}
        disabled={!Object.keys(outdated).length}
        onSubmit={async () => {
          if (
            await ing.run(
              `${B}/dependencies/ingest`,
              "POST",
              {
                area,
                outdated,
                ...(adv.filter(Boolean).length ? { advisories: adv.filter(Boolean) } : {}),
              },
              "Packages added.",
            )
          ) {
            setRows([{ name: "", current: "", wanted: "", latest: "" }]);
            setAdv([]);
          }
        }}
      >
        <Segmented
          name="Which part"
          value={area}
          onChange={setArea}
          options={[
            { id: "backend", label: "Backend" },
            { id: "frontend", label: "Frontend" },
          ]}
        />
        <RowGrid
          label="Outdated packages"
          columns={[
            { key: "name", head: "Package" },
            { key: "current", head: "Now" },
            { key: "wanted", head: "Wanted" },
            { key: "latest", head: "Latest" },
          ]}
          rows={rows}
          onChange={setRows}
          blank={{ name: "", current: "", wanted: "", latest: "" }}
          max={200}
          addLabel="Add a package"
        />
        <LineList
          label="Packages with a security notice"
          items={adv}
          onChange={setAdv}
          max={100}
          addLabel="Add a package name"
        />
      </FormCard>
      <Meter
        label="Upgrades done"
        value={num(d.applied)}
        max={Math.max(1, num(d.total, 1) + num(d.applied))}
        tone="ok"
      />
    </div>
  );
}

/* ---------- incident rollback ---------- */

const STEPS = [
  {
    id: "version_endpoint_matches_target",
    label: "The version shown by the system is the one we went back to",
  },
  { id: "smoke_tests_passed", label: "The quick health checks passed" },
  { id: "error_rate_back_to_normal", label: "Errors are back to normal" },
  { id: "users_informed", label: "People have been told" },
];

export function IncidentPanel() {
  const { releases } = useReleases();
  const [f, setF] = useState({ incidentRef: "", reason: "", severity: "high", toVersion: "" });
  const create = useResult<unknown>();
  const [id, setId] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [fail, setFail] = useState("");
  const act = useAction();
  const made = rec(create.data);
  const cur = id || str(made.id);
  const problem =
    f.incidentRef.trim().length < 3
      ? "Give the incident reference."
      : f.reason.trim().length < 10
        ? "Say why (at least 10 characters)."
        : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn" title="For live incidents only">
        An incident rollback needs a second person to approve it, is checked step by step, and is
        recorded in full.
      </Banner>
      <FormCard
        title="Ask to roll back"
        submit="Request the rollback"
        busy={create.busy}
        err={create.err}
        disabled={!!problem}
        onSubmit={() =>
          void create.run(`${B}/incident-rollbacks`, "POST", {
            incidentRef: f.incidentRef.trim(),
            reason: f.reason.trim(),
            severity: f.severity,
            ...(f.toVersion ? { toVersion: f.toVersion } : {}),
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Incident reference"
            value={f.incidentRef}
            onChange={(v) => setF({ ...f, incidentRef: v })}
            max={60}
          />
          <Segmented
            name="How serious"
            value={f.severity}
            onChange={(v) => setF({ ...f, severity: v })}
            options={["medium", "high", "critical"].map((x) => ({ id: x, label: words(x) }))}
          />
        </div>
        <Field
          label="Why"
          area
          rows={3}
          value={f.reason}
          onChange={(v) => setF({ ...f, reason: v })}
          max={1000}
        />
        <Select
          label="Go back to"
          value={f.toVersion}
          onChange={(v) => setF({ ...f, toVersion: v })}
          options={releases.map((r) => ({ id: r.version, label: `Version ${r.version}` }))}
          none="The previous release"
        />
        {made.id !== undefined && (
          <Banner tone="ok" title="Rollback requested">
            Its code is <span className="font-mono">{str(made.id)}</span>. A second person must now
            approve it.
          </Banner>
        )}
      </FormCard>
      <Section title="Carry out the rollback">
        <Field label="Rollback code" value={cur} onChange={setId} max={60} />
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Approve (second person)"
            sure="Yes, approve"
            disabled={!cur}
            onYes={() =>
              void act.run(`${B}/incident-rollbacks/${cur}/approve`, "POST", undefined, "Approved.")
            }
          />
          <TwoStep
            label="We have started"
            sure="Yes, it has started"
            disabled={!cur}
            onYes={() =>
              void act.run(
                `${B}/incident-rollbacks/${cur}/start`,
                "POST",
                undefined,
                "Marked as started.",
              )
            }
          />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Check each step</legend>
          {STEPS.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3">
              <Check
                label={s.label}
                checked={checks[s.id] === true}
                onChange={(v) => setChecks({ ...checks, [s.id]: v })}
              />
              <Go
                quiet
                busy={act.busy}
                disabled={!cur}
                onClick={() =>
                  void act.run(
                    `${B}/incident-rollbacks/${cur}/verify`,
                    "POST",
                    { step: s.id, ok: checks[s.id] === true },
                    "Step recorded.",
                  )
                }
              >
                Record
              </Go>
            </div>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Finished"
            sure="Yes, complete it"
            disabled={!cur || STEPS.some((s) => checks[s.id] !== true)}
            onYes={() =>
              void act.run(
                `${B}/incident-rollbacks/${cur}/complete`,
                "POST",
                undefined,
                "Rollback complete.",
              )
            }
          />
        </div>
        <Field
          label="What went wrong (to mark it failed)"
          value={fail}
          onChange={setFail}
          max={500}
        />
        <TwoStep
          label="It failed"
          danger
          sure="Yes, mark failed"
          disabled={!cur || fail.trim().length < 5}
          onYes={() =>
            void act.run(
              `${B}/incident-rollbacks/${cur}/failed`,
              "POST",
              { note: fail.trim() },
              "Marked as failed.",
            )
          }
        />
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
    </div>
  );
}
