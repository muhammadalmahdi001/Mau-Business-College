// A62 DEV — shipping: build readiness, releases, rollback, release notes and database migrations.
// Real routes (under /registry-dev44): GET /build/readiness, GET /build/plan, POST|GET /releases, GET /releases/current, GET /releases/rollback/preview, POST /releases/rollback,
// POST /release-notes, GET /release-notes/:id, GET /migrations/audit, GET /migrations/:id/down, GET /migrations/rollback-script.
import { useState } from "react";
import { apiFetchBlob } from "../../../lib/api";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, LineList, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { useDownload } from "./parts";

const B = "/registry-dev44";
const VERSION = /^v?\d+\.\d+\.\d+([-+][\w.]+)?$/;

export function BuildPanel() {
  const [v, setV] = useState("");
  const [go, setGo] = useState("");
  const plan = useGet<unknown>(go ? `${B}/build/plan?version=${encodeURIComponent(go)}` : null, [
    go,
  ]);
  const ready = useGet<unknown>(`${B}/build/readiness`);
  const d = rec(ready.data);
  const checks = asArr<Rec>(d.checks);
  return (
    <div className="space-y-4">
      <Section
        title="Is the build ready to ship?"
        action={
          <Go quiet onClick={ready.reload}>
            Check again
          </Go>
        }
      >
        <Loaded q={ready}>
          {() =>
            d.available === false ? (
              <Banner tone="warn" title="Not available in this deployment">
                {str(d.note)}
              </Banner>
            ) : (
              <>
                {checks.length ? (
                  <ul className="space-y-1 text-sm">
                    {checks.map((c, i) => (
                      <li
                        key={i}
                        className={`flex gap-2 border p-2 ${c.ok === false ? "border-red-300 bg-red-50/40" : "border-line"}`}
                      >
                        <span aria-hidden>{c.ok === false ? "✗" : "✓"}</span>
                        <span>
                          <span className="font-medium">{str(c.name ?? c.check)}</span>
                          {!!str(c.detail ?? c.message) && (
                            <span className="block text-xs text-ink/70">
                              {str(c.detail ?? c.message)}
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ResultView data={d} />
                )}
              </>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Plan a release"
        note="Lists what must happen, in order, to ship a version: build, migrate, switch over, check."
        submit="Show the plan"
        disabled={!VERSION.test(v.trim())}
        onSubmit={() => setGo(v.trim())}
      >
        <Field label="Version" value={v} onChange={setV} max={40} hint="For example 1.4.0" />
        {v && !VERSION.test(v.trim()) && (
          <p className="text-xs text-red-700">A version looks like 1.4.0.</p>
        )}
        {go && (
          <Loaded q={plan}>
            {(p) => {
              const o = rec(p);
              const steps = asArr<unknown>(o.steps);
              return steps.length ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  {steps.map((s, i) => (
                    <li key={i}>
                      {typeof s === "string" ? s : str(rec(s).text ?? rec(s).step ?? rec(s).title)}
                    </li>
                  ))}
                </ol>
              ) : (
                <ResultView data={p} />
              );
            }}
          </Loaded>
        )}
      </FormCard>
    </div>
  );
}

export function ReleasesPanel({ canRollback }: { canRollback: boolean }) {
  const [n, setN] = useState(0);
  const cur = useGet<unknown>(`${B}/releases/current`, [n]);
  const hist = useGet<unknown>(`${B}/releases?limit=30`, [n]);
  const [f, setF] = useState({ version: "", commit: "" });
  const [migs, setMigs] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [go, setGo] = useState("");
  const [why, setWhy] = useState("");
  const [loss, setLoss] = useState(false);
  const act = useAction(() => setN((x) => x + 1));
  const prev = useGet<unknown>(
    go ? `${B}/releases/rollback/preview?target=${encodeURIComponent(go)}` : null,
    [go],
  );
  const rows = asArr<Rec>(hist.data);
  const c = rec(cur.data);
  const p = rec(prev.data);
  return (
    <div className="space-y-4">
      <Section title="Running now">
        <Loaded q={cur}>
          {() =>
            c.version ? (
              <Stats>
                <Stat label="Version" value={str(c.version)} />
                <Stat label="Commit" value={str(c.commit).slice(0, 8) || "—"} />
                <Stat label="Released" value={when(str(c.createdAt))} />
              </Stats>
            ) : (
              <p className="text-sm text-ink/60">No release has been recorded yet.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Record a release"
        note="Do this each time a version goes live, so there is always a record to roll back from."
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!VERSION.test(f.version.trim())}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/releases`,
              "POST",
              {
                version: f.version.trim(),
                ...(f.commit.trim() ? { commit: f.commit.trim() } : {}),
                ...(migs.filter(Boolean).length ? { migrations: migs.filter(Boolean) } : {}),
                ...(notes.filter(Boolean).length ? { notes: notes.filter(Boolean) } : {}),
              },
              "Release recorded.",
            )
          ) {
            setF({ version: "", commit: "" });
            setMigs([]);
            setNotes([]);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Version"
            value={f.version}
            onChange={(v) => setF({ ...f, version: v })}
            max={40}
          />
          <Field
            label="Commit (optional)"
            value={f.commit}
            onChange={(v) => setF({ ...f, commit: v })}
            max={60}
          />
        </div>
        <LineList
          label="Database migrations in this release"
          items={migs}
          onChange={setMigs}
          max={200}
          addLabel="Add a migration"
        />
        <LineList label="Notes" items={notes} onChange={setNotes} max={50} addLabel="Add a note" />
      </FormCard>
      <Section title="History">
        <Loaded q={hist}>
          {() => (
            <ItemList
              rows={rows}
              empty="No releases yet."
              title={(r) => `Version ${str(r.version)}`}
              status={(r) => (r.rolledBack ? "rolled back" : "")}
              meta={(r) => [
                { k: "Released", v: when(str(r.createdAt)) },
                { k: "By", v: str(r.by) },
                { k: "Migrations", v: String(asArr(r.migrations).length) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Go back to an earlier version"
        note={
          canRollback
            ? "Preview first: it shows which migrations would be undone and whether data would be lost."
            : "Previewing is open to all developers; only administrators can roll back."
        }
      >
        <Select
          label="Roll back to"
          value={target}
          onChange={(v) => {
            setTarget(v);
            setGo("");
          }}
          options={rows
            .filter((r) => str(r.version) !== str(c.version))
            .map((r) => ({
              id: str(r.version),
              label: `Version ${str(r.version)} (${when(str(r.createdAt))})`,
            }))}
          none="Choose a version"
        />
        <Go disabled={!target} onClick={() => setGo(target)}>
          Preview the rollback
        </Go>
        {go && (
          <Loaded q={prev}>
            {() => (
              <div className="space-y-2">
                <Banner
                  tone={p.dataLoss === true ? "danger" : "neutral"}
                  title={
                    p.dataLoss === true
                      ? "Going back would lose data"
                      : "Going back is safe for data"
                  }
                >
                  {str(p.summary ?? p.message)}
                </Banner>
                <ResultView data={p} skip={["dataLoss", "summary", "message"]} />
                {canRollback && (
                  <div className="space-y-2 border-t border-line pt-2">
                    <Field
                      label="Why"
                      value={why}
                      onChange={setWhy}
                      max={500}
                      hint="At least 10 characters. Kept in the audit log."
                    />
                    {p.dataLoss === true && (
                      <Check
                        label="I accept that data will be lost"
                        checked={loss}
                        onChange={setLoss}
                      />
                    )}
                    <TwoStep
                      label="Roll back now"
                      danger
                      sure="Yes, roll back"
                      disabled={why.trim().length < 10 || (p.dataLoss === true && !loss)}
                      onYes={() =>
                        void act.run(
                          `${B}/releases/rollback`,
                          "POST",
                          {
                            target: go,
                            reason: why.trim(),
                            ...(loss ? { acceptDataLoss: true } : {}),
                          },
                          "Rolled back.",
                        )
                      }
                    />
                    {act.err && (
                      <p role="alert" className="text-sm text-red-700">
                        {act.err}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function ReleaseNotesPanel() {
  const [version, setVersion] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [fixes, setFixes] = useState<string[]>([]);
  const [save, setSave] = useState(true);
  const r = useResult<unknown>();
  const [look, setLook] = useState("");
  const saved = useGet<unknown>(look ? `${B}/release-notes/${look}` : null, [look]);
  const d = rec(r.data);
  const text = str(d.markdown ?? d.text ?? d.notes);
  return (
    <div className="space-y-4">
      <FormCard
        title="Write release notes"
        note="Give the feature codes that shipped; the notes are written in plain words from the feature list."
        submit="Write the notes"
        busy={r.busy}
        err={r.err}
        disabled={!VERSION.test(version.trim()) || !codes.filter(Boolean).length}
        onSubmit={() =>
          void r.run(`${B}/release-notes`, "POST", {
            version: version.trim(),
            codes: codes.filter(Boolean),
            ...(fixes.filter(Boolean).length ? { fixes: fixes.filter(Boolean) } : {}),
            save,
          })
        }
      >
        <Field label="Version" value={version} onChange={setVersion} max={40} />
        <LineList
          label="Feature codes"
          items={codes}
          onChange={setCodes}
          max={500}
          addLabel="Add a code"
          placeholder="For example CNT-101"
        />
        <LineList
          label="Bug fixes to mention"
          items={fixes}
          onChange={setFixes}
          max={100}
          addLabel="Add a fix"
        />
        <Check label="Keep a copy with the release" checked={save} onChange={setSave} />
        {text ? (
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-sm">
            {text}
          </pre>
        ) : (
          r.data !== null && <ResultView data={r.data} />
        )}
      </FormCard>
      <Section title="Read the notes of an earlier release">
        <div className="flex flex-wrap items-end gap-3">
          <Field
            label="Release"
            value={look}
            onChange={setLook}
            max={60}
            hint="The release's code from the history."
          />
        </div>
        {look.trim().length > 3 && (
          <Loaded q={saved}>
            {(s) => (
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-sm">
                {str(rec(s).markdown ?? rec(s).text) || JSON.stringify(s, null, 2)}
              </pre>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function MigrationsPanel() {
  const audit = useGet<unknown>(`${B}/migrations/audit`);
  const [id, setId] = useState("");
  const down = useGet<unknown>(id ? `${B}/migrations/${id}/down` : null, [id]);
  const [target, setTarget] = useState("");
  const script = useResult<unknown>();
  const dl = useDownload();
  const a = rec(audit.data);
  const rows = asArr<Rec>(a.migrations ?? a.rows);
  return (
    <div className="space-y-4">
      <Section
        title="Can every migration be undone?"
        note="A migration with no way back makes a rollback risky."
      >
        <Loaded q={audit}>
          {() => (
            <>
              <Stats>
                <Stat label="Migrations" value={num(a.total, rows.length)} />
                <Stat label="Reversible" value={num(a.reversible)} tone="ok" />
                <Stat
                  label="One-way"
                  value={num(a.irreversible ?? a.oneWay)}
                  tone={num(a.irreversible ?? a.oneWay) ? "warn" : "ok"}
                />
              </Stats>
              {rows.length ? (
                <AutoTable
                  caption="Migrations"
                  rows={rows}
                  only={["id", "name", "reversible", "risk", "note"]}
                  max={4}
                />
              ) : (
                <ResultView data={audit.data} />
              )}
            </>
          )}
        </Loaded>
      </Section>
      <Section title="What undoing one migration does">
        <Select
          label="Migration"
          value={id}
          onChange={setId}
          options={rows.map((r) => ({ id: str(r.id ?? r.name), label: str(r.name ?? r.id) }))}
          none="Choose a migration"
        />
        {id && <Loaded q={down}>{(d) => <ResultView data={d} caption="Undo plan" />}</Loaded>}
      </Section>
      <FormCard
        title="Script to go back to a migration"
        note="Makes the SQL that would take the database back to the chosen migration. Read it before running it."
        submit="Make the script"
        busy={script.busy}
        err={script.err}
        disabled={!target.trim()}
        onSubmit={() =>
          void script.run(
            `${B}/migrations/rollback-script?target=${encodeURIComponent(target.trim())}`,
            "GET",
          )
        }
      >
        <Select
          label="Go back to"
          value={target}
          onChange={setTarget}
          options={rows.map((r) => ({ id: str(r.id ?? r.name), label: str(r.name ?? r.id) }))}
          none="Choose a migration"
        />
        {script.data !== null && (
          <>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap border border-line bg-white p-3 text-xs">
              {str(rec(script.data).script ?? rec(script.data).sql) ||
                JSON.stringify(script.data, null, 2)}
            </pre>
            <Go
              quiet
              onClick={() =>
                void dl.run(
                  () =>
                    apiFetchBlob(
                      `${B}/migrations/rollback-script?target=${encodeURIComponent(target.trim())}`,
                    ),
                  "rollback.sql",
                )
              }
            >
              Download
            </Go>
            {dl.note}
          </>
        )}
      </FormCard>
    </div>
  );
}
