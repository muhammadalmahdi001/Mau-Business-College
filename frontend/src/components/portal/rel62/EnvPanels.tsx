// A62 REL — moving a release through test and staging, checking it works, secrets and database migrations.
// Real routes (under /registry-rel41): POST|GET /deploy/test, POST /deploy/test/:id/finish, POST|GET /deploy/staging, POST /deploy/staging/:id/finish, POST /smoke/run, GET /smoke,
// POST /secrets, POST /secrets/rotate, GET /secrets/check, GET /secrets/drift, GET /migrations/plan, POST /migrations/run, GET /migrations/history.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, label as words, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, useResult } from "../ui62";
import { B, ReleaseSelect, useReleases } from "./scope";

const ENVS = ["test", "staging", "production"];

function Deploy({ env }: { env: "test" | "staging" }) {
  const { releases } = useReleases();
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(env === "test" ? `${B}/deploy/test` : `${B}/deploy/staging`, [
    env,
    n,
  ]);
  const [id, setId] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState("");
  const [fn, setFn] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const rows = asArr<Rec>(rec(hist.data).deployments ?? hist.data);
  const request = () =>
    env === "test"
      ? act.run(
          `${B}/deploy/test`,
          "POST",
          { releaseId: id, ...(note.trim() ? { note: note.trim() } : {}) },
          "Deployment requested.",
        )
      : act.run(
          `${B}/deploy/staging`,
          "POST",
          { releaseId: id, ...(note.trim() ? { note: note.trim() } : {}) },
          "Deployment requested.",
        );
  const finish = (rid: string, outcome: string) =>
    env === "test"
      ? act.run(
          `${B}/deploy/test/${rid}/finish`,
          "POST",
          { outcome, ...(fn.trim() ? { note: fn.trim() } : {}) },
          "Recorded.",
        )
      : act.run(
          `${B}/deploy/staging/${rid}/finish`,
          "POST",
          { outcome, ...(fn.trim() ? { note: fn.trim() } : {}) },
          "Recorded.",
        );
  return (
    <div className="space-y-4">
      <FormCard
        title={`Put a release on ${env}`}
        note={
          env === "staging"
            ? "Staging needs the release to have passed on test first and to be approved."
            : "Test is where a new release is tried first."
        }
        submit="Request the deployment"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!id}
        onSubmit={async () => {
          if (await request()) {
            setNote("");
          }
        }}
      >
        <ReleaseSelect value={id} onChange={setId} releases={releases} />
        <Field label="A note (optional)" value={note} onChange={setNote} max={300} />
      </FormCard>
      <Section title={`Deployments to ${env}`}>
        <Loaded q={hist}>
          {() => (
            <ItemList
              rows={rows}
              empty="Nothing has been deployed here yet."
              title={(r) => `Version ${str(r.version ?? rec(r.release).version)}`}
              status={(r) => str(r.status ?? r.outcome)}
              meta={(r) => [
                { k: "Requested", v: when(str(r.createdAt)) },
                { k: "By", v: str(r.by) },
                { k: "Note", v: str(r.note) },
              ]}
              body={(r) =>
                open === str(r.id) ? (
                  <div className="mt-2 space-y-2 border-t border-line pt-2">
                    <Field
                      label="How did it go? (optional)"
                      value={fn}
                      onChange={setFn}
                      max={300}
                    />
                    <div className="flex gap-3">
                      <Go
                        busy={act.busy}
                        onClick={() => void finish(str(r.id), "succeeded").then(() => setOpen(""))}
                      >
                        It worked
                      </Go>
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() => void finish(str(r.id), "failed").then(() => setOpen(""))}
                      >
                        It failed
                      </Go>
                    </div>
                  </div>
                ) : null
              }
              actions={(r) =>
                /requested|running|pending/.test(str(r.status ?? r.outcome)) ? (
                  <button
                    type="button"
                    className="min-h-[44px] text-sm text-navy underline"
                    onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}
                  >
                    Record the outcome
                  </button>
                ) : null
              }
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}
export const TestDeployPanel = () => <Deploy env="test" />;
export const StagingDeployPanel = () => <Deploy env="staging" />;

export function SmokePanel() {
  const { releases } = useReleases();
  const [env, setEnv] = useState("staging");
  const [id, setId] = useState("");
  const [url, setUrl] = useState("");
  const run = useResult<unknown>();
  const hist = useGet<unknown>(`${B}/smoke?environment=${env}`, [env, run.at]);
  const d = rec(run.data);
  const rows = asArr<Rec>(rec(hist.data).runs ?? hist.data);
  const bad = url.trim() !== "" && !/^https?:\/\/\S+$/.test(url.trim());
  return (
    <div className="space-y-4">
      <FormCard
        title="Run the quick health checks"
        note="A short set of checks that the main pages and sign-in answer. Run after every deployment."
        submit="Run the checks"
        busy={run.busy}
        err={run.err}
        disabled={bad}
        onSubmit={() =>
          void run.run(`${B}/smoke/run`, "POST", {
            environment: env,
            ...(id ? { releaseId: id } : {}),
            ...(url.trim() ? { baseUrl: url.trim() } : {}),
          })
        }
      >
        <Segmented
          name="Environment"
          value={env}
          onChange={setEnv}
          options={ENVS.map((e) => ({ id: e, label: words(e) }))}
        />
        <ReleaseSelect
          value={id}
          onChange={setId}
          releases={releases}
          label="For release (optional)"
        />
        <Field
          label="Address to check (optional)"
          value={url}
          onChange={setUrl}
          max={300}
          hint="Leave empty to use this environment's own address."
        />
        {bad && (
          <p className="text-xs text-red-700">The address should start with http:// or https://.</p>
        )}
        {run.data !== null && (
          <Banner
            tone={d.ok === true || d.passed === true ? "ok" : "danger"}
            title={d.ok === true || d.passed === true ? "Every check passed" : "Some checks failed"}
          >
            <ResultView data={run.data} skip={["ok", "passed"]} />
          </Banner>
        )}
      </FormCard>
      <Section title={`Earlier runs on ${env}`}>
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Smoke runs"
              rows={rows.map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "ok", "passed", "failed", "version"]}
              empty="No runs yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function SecretsPanel() {
  const [env, setEnv] = useState("production");
  const check = useGet<unknown>(`${B}/secrets/check?environment=${env}`, [env]);
  const [a, setA] = useState("staging");
  const [b, setB] = useState("production");
  const drift = useGet<unknown>(`${B}/secrets/drift?a=${a}&b=${b}`, [a, b]);
  const [f, setF] = useState({ keyName: "", value: "" });
  const [req, setReq] = useState(true);
  const act = useAction(check.reload);
  const rot = useAction(check.reload);
  const keyBad = !/^[A-Z][A-Z0-9_]{2,60}$/.test(f.keyName);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Secret values are never shown">
        This screen lists which secrets exist and whether each is set, strong and current. Values
        you type here are sent once and stored encrypted.
      </Banner>
      <Section
        title="Are all the secrets in place?"
        action={
          <Segmented
            name="Environment"
            value={env}
            onChange={setEnv}
            options={ENVS.map((e) => ({ id: e, label: words(e) }))}
          />
        }
      >
        <Loaded q={check}>{(d) => <ResultView data={d} caption="Secrets" />}</Loaded>
      </Section>
      <Section
        title="Difference between two environments"
        note="Secrets that exist in one but not the other."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Compare"
            value={a}
            onChange={setA}
            options={ENVS.map((e) => ({ id: e, label: words(e) }))}
          />
          <Select
            label="With"
            value={b}
            onChange={setB}
            options={ENVS.map((e) => ({ id: e, label: words(e) }))}
          />
        </div>
        {a === b ? (
          <p className="text-xs text-red-700">Choose two different environments.</p>
        ) : (
          <Loaded q={drift}>{(d) => <ResultView data={d} caption="Drift" />}</Loaded>
        )}
      </Section>
      <FormCard
        title="Register a secret"
        note="Record that a secret is needed, and optionally give its first value."
        submit="Register"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={keyBad || (f.value !== "" && f.value.length < 8)}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/secrets`,
              "POST",
              {
                environment: env,
                keyName: f.keyName,
                required: req,
                ...(f.value ? { value: f.value } : {}),
              },
              "Secret registered.",
            )
          )
            setF({ keyName: "", value: "" });
        }}
      >
        <Field
          label="Name"
          value={f.keyName}
          onChange={(v) => setF({ ...f, keyName: v.toUpperCase() })}
          max={60}
          hint="Capital letters, digits and underscores, for example SMTP_PASSWORD."
        />
        <Field
          label="Value (optional)"
          type="password"
          value={f.value}
          onChange={(v) => setF({ ...f, value: v })}
          max={4000}
          hint="At least 8 characters. Easy words like “password” are refused."
        />
        <Check label="The system will not start without it" checked={req} onChange={setReq} />
        {keyBad && f.keyName && (
          <p className="text-xs text-red-700">
            Use capital letters, digits and underscores (3 to 61 characters).
          </p>
        )}
      </FormCard>
      <FormCard
        title="Rotate a secret"
        note="Replace a secret's value, for example after someone with access leaves."
        submit="Rotate"
        busy={rot.busy}
        msg={rot.msg}
        err={rot.err}
        disabled={keyBad || f.value.length < 8}
        onSubmit={async () => {
          if (
            await rot.run(
              `${B}/secrets/rotate`,
              "POST",
              { environment: env, keyName: f.keyName, value: f.value },
              "Secret rotated.",
            )
          )
            setF({ keyName: "", value: "" });
        }}
      >
        <p className="text-xs text-ink/60">
          Uses the name and value typed in the box above, in the {env} environment.
        </p>
      </FormCard>
    </div>
  );
}

export function MigrationsPanel() {
  const { releases } = useReleases();
  const plan = useGet<unknown>(`${B}/migrations/plan`);
  const hist = useGet<unknown>(`${B}/migrations/history`);
  const [env, setEnv] = useState("test");
  const [rel, setRel] = useState("");
  const [dry, setDry] = useState(true);
  const [ack, setAck] = useState<string[]>([]);
  const run = useResult<unknown>();
  const d = rec(plan.data);
  const risky = asArr<Rec>(d.destructive ?? d.risky).map((x) => str(x.name ?? x));
  const rows = asArr<Rec>(rec(hist.data).runs ?? hist.data);
  return (
    <div className="space-y-4">
      <Section
        title="Migrations waiting to run"
        note="Changes to the database that have been written but not applied."
        action={
          <Go quiet onClick={plan.reload}>
            Refresh
          </Go>
        }
      >
        <Loaded q={plan}>
          {(p) => (
            <>
              <ResultView data={p} caption="Pending" />
              {risky.length > 0 && (
                <Banner tone="warn" title="Some migrations remove or reshape data">
                  Read them before running for real. You must tick each one to confirm.
                </Banner>
              )}
            </>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Run the migrations"
        note="Do a dry run first: it shows what would happen without changing anything."
        submit={dry ? "Dry run" : "Run for real"}
        danger={!dry}
        busy={run.busy}
        err={run.err}
        disabled={!dry && risky.some((r) => !ack.includes(r))}
        onSubmit={() =>
          void run.run(`${B}/migrations/run`, "POST", {
            environment: env,
            ...(rel ? { releaseId: rel } : {}),
            dryRun: dry,
            ...(ack.length ? { acknowledge: ack } : {}),
          })
        }
      >
        <Segmented
          name="Environment"
          value={env}
          onChange={setEnv}
          options={ENVS.map((e) => ({ id: e, label: words(e) }))}
        />
        <ReleaseSelect
          value={rel}
          onChange={setRel}
          releases={releases}
          label="For release (optional)"
        />
        <Check label="Dry run only (nothing is changed)" checked={dry} onChange={setDry} />
        {!dry && risky.length > 0 && (
          <fieldset>
            <legend className="text-sm font-medium">I have read these and accept them</legend>
            {risky.map((r) => (
              <Check
                key={r}
                label={r}
                checked={ack.includes(r)}
                onChange={(v) => setAck(v ? [...ack, r] : ack.filter((x) => x !== r))}
              />
            ))}
          </fieldset>
        )}
        {run.data !== null && <ResultView data={run.data} caption="Result" />}
      </FormCard>
      <Section title="What has been run">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Migration runs"
              rows={rows.map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
              only={["when", "environment", "dryRun", "applied", "ok", "by"]}
              empty="Nothing has run yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}
