// A61 SEC37 — looking after the data itself: encryption keys, accounts used by other systems, how long each kind of record is kept (and legal holds), what personal data is collected and why,
// access reviews, safe test data, and the release acceptance check.
// Real routes (under /registry-sec37): GET /encryption, POST /encryption/rotate|reencrypt|compromised, GET|POST /service-accounts, GET /service-accounts/scopes, POST /service-accounts/:id/status|rotate,
// GET|POST /audit-retention, POST /audit-retention/purge, GET /minimisation, GET|POST /minimisation/inventory, GET|POST /retention/rules, GET|POST /retention/holds, POST /retention/holds/:id/release, POST /retention/run,
// GET|POST /reviews/data|privileged, POST /reviews/items/:id/decide, POST /reviews/:id/sign-off, GET /test-data, POST /test-data/masked-export, GET /acceptance, POST /acceptance/run.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, TwoStep, useCall } from "../ui56";
import {
  Banner,
  DateTimeField,
  NumberField,
  Toggle,
  clip,
  label as words,
  num,
  rec,
  str,
} from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select, TickGroup } from "../ui60";
import {
  AutoTable,
  FactList,
  Result,
  inDays,
  intOr,
  iso,
  nice,
  rowsIn,
  saveText,
  tx,
} from "../ui61";

const B = "/registry-sec37";
const Note = ({ a }: { a: { err: string; msg: string } }) => (
  <>
    {a.err && (
      <p role="alert" className="text-sm text-red-700">
        {a.err}
      </p>
    )}
    {a.msg && (
      <p role="status" className="text-sm text-green-800">
        {a.msg}
      </p>
    )}
  </>
);

function Encryption() {
  const q = useGet<unknown>(`${B}/encryption`);
  const [env, setEnv] = useState("");
  const [ver, setVer] = useState("");
  const act = useAction(q.reload);
  const keys = rowsIn(q.data, "keys", "versions", "items");
  const envOk = /^[A-Z][A-Z0-9_]{2,60}$/.test(env);
  return (
    <div className="space-y-4">
      <Aside>
        Sensitive fields such as national ID numbers are encrypted with a key held outside the
        database. Changing the key adds a new version; “Re-encrypt” moves old data to the newest
        version. Name the setting that holds the key, never the key itself.
      </Aside>
      <Panel title="Encryption keys">
        <Loaded q={q}>
          {() => (
            <AutoTable
              rows={keys}
              caption="Encryption key versions"
              max={5}
              empty="No key versions."
            />
          )}
        </Loaded>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Start using a new key"
          submit="Rotate"
          busy={act.busy}
          disabled={!envOk}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/encryption/rotate`,
                "POST",
                { envName: env },
                "A new key version is active.",
              )
            )
              setEnv("");
          }}
        >
          <Field
            label="Name of the setting that holds the key"
            value={env}
            onChange={(v) => setEnv(v.toUpperCase())}
            hint={
              env && !envOk
                ? "Capital letters, digits and underscores, starting with a letter."
                : "For example FIELD_KEY_V2."
            }
          />
        </FormCard>
        <Panel title="After a change or a leak">
          <TwoStep
            label="Re-encrypt all data with the newest key"
            sure="Yes, start it"
            onYes={() =>
              act.run(`${B}/encryption/reencrypt`, "POST", undefined, "Re-encryption done.")
            }
          />
          <NumberField
            label="Mark this key version as compromised"
            value={ver}
            onChange={setVer}
            min={0}
            hint="Data under it is re-encrypted at once."
          />
          <TwoStep
            danger
            label="Mark it as compromised"
            sure="Yes, it is compromised"
            disabled={intOr(ver) === null}
            onYes={() =>
              act.run(
                `${B}/encryption/compromised`,
                "POST",
                { version: intOr(ver) },
                "Marked, and data moved to a safe key.",
              )
            }
          />
        </Panel>
      </div>
      <Note a={act} />
    </div>
  );
}

function ServiceAccounts() {
  const q = useGet<unknown>(`${B}/service-accounts`);
  const sc = useGet<unknown>(`${B}/service-accounts/scopes`);
  const dir = useDirectory();
  const [f, setF] = useState({ name: "", purpose: "", expires: inDays(180), owner: "" });
  const [scopes, setScopes] = useState<string[]>([]);
  const act = useAction(q.reload);
  const known = rowsIn(sc.data, "scopes")
    .map((s) => str(s.id ?? s.name))
    .filter(Boolean);
  const scopeList = known.length
    ? known
    : Array.isArray(sc.data)
      ? (sc.data as unknown[]).map(String)
      : [];
  const [secret, setSecret] = useState("");
  const mk = useCall<unknown>();
  const grab = (d: unknown) => {
    const o = rec(d);
    const sec = str(o.secret ?? o.token ?? o.apiKey ?? rec(o.account).secret);
    if (sec) setSecret(sec);
    q.reload();
  };
  return (
    <div className="space-y-4">
      <Aside>
        A service account lets another system, such as the Moodle sync, call this one. It gets only
        the permissions you tick, and it expires. The secret is shown once; copy it straight away.
      </Aside>
      {secret && (
        <Banner tone="warn" title="Copy this secret now">
          It will not be shown again.
          <code className="mt-1 block break-all bg-white p-2 text-xs">{secret}</code>
          <button type="button" className="mt-1 text-sm underline" onClick={() => setSecret("")}>
            I have copied it
          </button>
        </Banner>
      )}
      <Panel title="Service accounts">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rowsIn(q.data, "accounts", "items")}
              empty="No service accounts."
              title={(r) => str(r.name)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "For", v: clip(tx(r, "purpose"), 100) },
                {
                  k: "May",
                  v: Array.isArray(r.scopes)
                    ? (r.scopes as string[]).map((s) => words(s.replace(":", " "))).join(", ")
                    : "",
                },
                { k: "Expires", v: stampOf(r.expiresAt) },
                { k: "Last used", v: stampOf(r.lastUsedAt) },
              ]}
              actions={(r) => (
                <>
                  <TwoStep
                    label="Replace its secret"
                    sure="Yes, replace it"
                    onYes={async () => {
                      const d = await mk.call(`${B}/service-accounts/${idOf(r)}/rotate`, "POST");
                      if (d) grab(d);
                    }}
                  />
                  <Go
                    quiet
                    busy={act.busy}
                    onClick={() =>
                      act.run(
                        `${B}/service-accounts/${idOf(r)}/status`,
                        "POST",
                        { status: str(r.status) === "active" ? "disabled" : "active" },
                        "Updated.",
                      )
                    }
                  >
                    {str(r.status) === "active" ? "Disable" : "Enable"}
                  </Go>
                </>
              )}
            />
          )}
        </Loaded>
        <Note a={act} />
        {mk.err && (
          <p role="alert" className="text-sm text-red-700">
            {mk.err}
          </p>
        )}
      </Panel>
      <FormCard
        title="Create a service account"
        submit="Create it"
        busy={mk.busy}
        disabled={
          f.name.trim().length < 3 || f.purpose.trim().length < 5 || !scopes.length || !f.expires
        }
        onSubmit={async () => {
          const d = await mk.call(`${B}/service-accounts`, "POST", {
            name: f.name.trim(),
            purpose: f.purpose.trim(),
            scopes,
            expiresAt: new Date(`${f.expires}T23:59:00`).toISOString(),
            ownerId: f.owner || undefined,
          });
          if (d) {
            grab(d);
            setF({ name: "", purpose: "", expires: inDays(180), owner: "" });
            setScopes([]);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} max={60} />
          <Field
            label="What it is for"
            value={f.purpose}
            onChange={(v) => setF({ ...f, purpose: v })}
            max={200}
          />
        </div>
        <TickGroup
          legend="What it may do"
          columns={2}
          value={scopes}
          onChange={setScopes}
          options={scopeList.map((s) => ({ id: s, label: nice(s.replace(":", " ")) }))}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Expires on
            <input
              type="date"
              className="input mt-1 w-full"
              value={f.expires}
              min={inDays(1)}
              onChange={(e) => setF({ ...f, expires: e.target.value })}
            />
          </label>
          <PersonPicker
            labelText="Responsible person (optional)"
            value={f.owner}
            onChange={(v) => setF({ ...f, owner: v })}
            people={dir.people}
            ok={dir.ok}
            roles={["ICT_ADMIN", "SUPER_ADMIN"]}
          />
        </div>
      </FormCard>
    </div>
  );
}

const ACTIONS = [
  { id: "delete", label: "Delete" },
  { id: "anonymise", label: "Anonymise" },
  { id: "archive", label: "Archive" },
  { id: "review", label: "Ask a person to review" },
];
function Retention() {
  const rules = useGet<unknown>(`${B}/retention/rules`);
  const holds = useGet<unknown>(`${B}/retention/holds`);
  const [r, setR] = useState({
    recordClass: "",
    days: "365",
    action: "review",
    basis: "",
    enabled: true,
  });
  const [h, setH] = useState({ recordClass: "", reference: "", reason: "" });
  const act = useAction(() => {
    rules.reload();
    holds.reload();
  });
  const run = useCall<unknown>();
  const [dry, setDry] = useState(true);
  const rb = !/^[a-z_]{3,50}$/.test(r.recordClass)
    ? "Use lower-case words joined by underscores, such as failed_logins."
    : (intOr(r.days) ?? 0) < 1
      ? "Keep for at least 1 day."
      : r.basis.trim().length < 5
        ? "State the legal or business reason."
        : "";
  return (
    <div className="space-y-4">
      <Aside>
        For each kind of record, say how long it is kept and what then happens. Only some kinds are
        safe to delete automatically; the rest are put in front of a person. A legal hold stops any
        deletion of that kind until it is released.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Retention rules">
          <Loaded q={rules}>
            {() => (
              <ItemList
                rows={rowsIn(rules.data, "rules", "items")}
                empty="No rules set."
                title={(x) => nice(str(x.recordClass))}
                status={(x) => (x.enabled === false ? "off" : "on")}
                meta={(x) => [
                  { k: "Keep for", v: `${num(x.retainDays)} days` },
                  { k: "Then", v: words(tx(x, "action")) },
                  { k: "Why", v: clip(tx(x, "basis"), 100) },
                ]}
              />
            )}
          </Loaded>
        </Panel>
        <Panel title="Legal holds">
          <Loaded q={holds}>
            {() => (
              <ItemList
                rows={rowsIn(holds.data, "holds", "items")}
                empty="No holds in force."
                title={(x) => `${nice(str(x.recordClass))} — ${tx(x, "reference")}`}
                status={(x) => (x.releasedAt ? "released" : "in force")}
                meta={(x) => [
                  { k: "Why", v: clip(tx(x, "reason"), 120) },
                  { k: "Placed", v: stampOf(x.createdAt) },
                ]}
                actions={(x) =>
                  !x.releasedAt && (
                    <TwoStep
                      label="Release"
                      sure="Yes, release"
                      onYes={() =>
                        act.run(
                          `${B}/retention/holds/${idOf(x)}/release`,
                          "POST",
                          undefined,
                          "Hold released.",
                        )
                      }
                    />
                  )
                }
              />
            )}
          </Loaded>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Set a rule"
          submit="Save the rule"
          busy={act.busy}
          disabled={!!rb}
          onSubmit={() =>
            act.run(
              `${B}/retention/rules`,
              "POST",
              {
                recordClass: r.recordClass,
                retainDays: intOr(r.days),
                action: r.action,
                basis: r.basis.trim(),
                enabled: r.enabled,
              },
              "Rule saved.",
            )
          }
        >
          <Field
            label="Kind of record"
            value={r.recordClass}
            onChange={(v) => setR({ ...r, recordClass: v.toLowerCase().replace(/\s+/g, "_") })}
          />
          <NumberField
            label="Keep for"
            suffix="days"
            value={r.days}
            onChange={(v) => setR({ ...r, days: v })}
            min={1}
          />
          <Select
            label="Then"
            value={r.action}
            onChange={(v) => setR({ ...r, action: v })}
            options={ACTIONS}
          />
          <Field
            label="Reason"
            value={r.basis}
            onChange={(v) => setR({ ...r, basis: v })}
            max={200}
          />
          <Toggle label="Rule is on" on={r.enabled} onChange={(v) => setR({ ...r, enabled: v })} />
          {rb && <p className="text-xs text-red-700">{rb}</p>}
        </FormCard>
        <FormCard
          title="Place a legal hold"
          submit="Place the hold"
          busy={act.busy}
          disabled={!h.recordClass.trim() || !h.reference.trim() || h.reason.trim().length < 5}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/retention/holds`,
                "POST",
                {
                  recordClass: h.recordClass.trim(),
                  reference: h.reference.trim(),
                  reason: h.reason.trim(),
                },
                "Hold placed.",
              )
            )
              setH({ recordClass: "", reference: "", reason: "" });
          }}
        >
          <Select
            label="Kind of record"
            value={h.recordClass}
            onChange={(v) => setH({ ...h, recordClass: v })}
            none="Choose…"
            options={rowsIn(rules.data, "rules", "items").map((x) => ({
              id: str(x.recordClass),
              label: nice(str(x.recordClass)),
            }))}
          />
          <Field
            label="Case reference"
            value={h.reference}
            onChange={(v) => setH({ ...h, reference: v })}
            max={60}
          />
          <Field
            label="Why"
            value={h.reason}
            onChange={(v) => setH({ ...h, reason: v })}
            max={300}
          />
        </FormCard>
      </div>
      <Panel
        title="Run the clean-up"
        note="A trial run only counts what would be removed. Do a trial run first."
      >
        <Check label="Trial run only (nothing is removed)" checked={dry} onChange={setDry} />
        <Go busy={run.busy} onClick={() => run.call(`${B}/retention/run`, "POST", { dryRun: dry })}>
          {dry ? "Count what would go" : "Run it for real"}
        </Go>
        {run.err && (
          <p role="alert" className="text-sm text-red-700">
            {run.err}
          </p>
        )}
        {run.data !== null && <FactList data={run.data} />}
      </Panel>
      <Note a={act} />
    </div>
  );
}

function Minimisation() {
  const q = useGet<unknown>(`${B}/minimisation`);
  const inv = useGet<unknown>(`${B}/minimisation/inventory`);
  const [f, setF] = useState({ model: "", field: "", purpose: "", basis: "", required: false });
  const act = useAction(() => {
    q.reload();
    inv.reload();
  });
  return (
    <div className="space-y-4">
      <Aside>
        Collect only the personal data you need. This list records, for each stored field, why it is
        kept and on what legal basis. A field with no entry is flagged.
      </Aside>
      <Panel title="Fields not yet explained">
        <Loaded q={q}>
          {(d) => {
            const o = rec(d);
            const un = rowsIn(o, "unexplained", "missing", "fields");
            return un.length ? (
              <AutoTable rows={un} caption="Fields with no stated purpose" max={4} />
            ) : (
              <Banner tone="ok">Every stored personal field has a purpose.</Banner>
            );
          }}
        </Loaded>
      </Panel>
      <Panel title="Data inventory">
        <Loaded q={inv}>
          {() => (
            <AutoTable
              rows={rowsIn(inv.data, "inventory", "items", "fields")}
              caption="Data inventory"
              max={6}
              empty="Nothing recorded."
            />
          )}
        </Loaded>
      </Panel>
      <FormCard
        title="Explain a field"
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={
          !f.model.trim() ||
          !f.field.trim() ||
          f.purpose.trim().length < 5 ||
          f.basis.trim().length < 3
        }
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/minimisation/inventory`,
              "POST",
              {
                model: f.model.trim(),
                field: f.field.trim(),
                purpose: f.purpose.trim(),
                legalBasis: f.basis.trim(),
                required: f.required,
              },
              "Saved.",
            )
          )
            setF({ model: "", field: "", purpose: "", basis: "", required: false });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Table"
            value={f.model}
            onChange={(v) => setF({ ...f, model: v })}
            placeholder="e.g. StaffProfile"
          />
          <Field
            label="Field"
            value={f.field}
            onChange={(v) => setF({ ...f, field: v })}
            placeholder="e.g. nationalId"
          />
        </div>
        <Field
          label="Why it is kept"
          value={f.purpose}
          onChange={(v) => setF({ ...f, purpose: v })}
          max={300}
        />
        <Field
          label="Legal basis"
          value={f.basis}
          onChange={(v) => setF({ ...f, basis: v })}
          max={120}
        />
        <Check
          label="The service cannot work without it"
          checked={f.required}
          onChange={(v) => setF({ ...f, required: v })}
        />
      </FormCard>
    </div>
  );
}

function AccessReviews() {
  const [kind, setKind] = useState("data");
  const q = useGet<unknown>(`${B}/reviews/${kind}`, [kind]);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(q.reload);
  const o = rec(q.data);
  const items = rowsIn(o, "items", "pending", "entries");
  const campaigns = rowsIn(o, "campaigns", "reviews");
  return (
    <div className="space-y-4">
      <Aside>
        Every so often, someone checks who can see personal data or use privileged powers, and
        decides for each person: keep, reduce or remove. The campaign is signed off only when every
        entry has a decision.
      </Aside>
      <Select
        label="Review of"
        value={kind}
        onChange={setKind}
        options={[
          { id: "data", label: "Who can see personal data" },
          { id: "privileged", label: "Who has privileged powers" },
        ]}
      />
      <Panel title="Campaigns">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={campaigns}
              empty="No campaign is open."
              title={(r) => str(r.title)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "Due", v: stampOf(r.dueAt) },
                { k: "Decided", v: `${num(r.decided)} of ${num(r.total)}` },
              ]}
              actions={(r) =>
                str(r.status) !== "signed_off" && (
                  <TwoStep
                    label="Sign it off"
                    sure="Yes, sign off"
                    onYes={() =>
                      act.run(`${B}/reviews/${idOf(r)}/sign-off`, "POST", undefined, "Signed off.")
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
      </Panel>
      {items.length > 0 && (
        <Panel title="Entries to decide">
          <Field label="Note for the decision" value={note} onChange={setNote} max={300} />
          <ItemList
            rows={items.slice(0, 50)}
            title={(r) => tx(r, "who", "name", "email", "subject")}
            status={(r) => tx(r, "decision")}
            meta={(r) => [{ k: "Has", v: clip(tx(r, "access", "role", "detail"), 120) }]}
            actions={(r) =>
              !r.decision && (
                <>
                  {["keep", "reduce", "remove"].map((d) => (
                    <Go
                      key={d}
                      quiet={d === "keep"}
                      danger={d === "remove"}
                      busy={act.busy}
                      disabled={d !== "keep" && note.trim().length < 5}
                      onClick={() =>
                        act.run(
                          `${B}/reviews/items/${idOf(r)}/decide`,
                          "POST",
                          { decision: d, note: note.trim() },
                          "Decision recorded.",
                        )
                      }
                    >
                      {words(d)}
                    </Go>
                  ))}
                </>
              )
            }
          />
        </Panel>
      )}
      <FormCard
        title="Open a campaign"
        submit="Open it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={title.trim().length < 5 || !due}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/reviews/${kind}/open`,
              "POST",
              { title: title.trim(), dueAt: iso(due) },
              "Campaign opened.",
            )
          ) {
            setTitle("");
            setDue("");
          }
        }}
      >
        <Field
          label="Title"
          value={title}
          onChange={setTitle}
          max={120}
          placeholder="e.g. Term 1 access review"
        />
        <DateTimeField label="Finish by" value={due} onChange={setDue} />
      </FormCard>
    </div>
  );
}

function Release() {
  const td = useGet<unknown>(`${B}/test-data`);
  const acc = useGet<unknown>(`${B}/acceptance`);
  const [entity, setEntity] = useState("students");
  const [take, setTake] = useState("500");
  const [signed, setSigned] = useState<string[]>([]);
  const ex = useCall<unknown>();
  const run = useCall<unknown>();
  const checks = [
    "Penetration test report reviewed",
    "Disaster-recovery restore test witnessed",
    "Third-party processors reviewed",
    "Staff security briefing completed",
  ];
  const result = rec(run.data);
  const fails = rowsIn(result, "failed", "failures", "blockers");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Test data"
          note="Real personal data must never be copied into a test system. Export a masked copy instead."
        >
          <Loaded q={td}>{(d) => <FactList data={d} />}</Loaded>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="What to export"
              value={entity}
              onChange={setEntity}
              options={[
                { id: "students", label: "Learners" },
                { id: "staff", label: "Staff" },
                { id: "enrolments", label: "Enrolments" },
              ]}
            />
            <NumberField
              label="How many records"
              value={take}
              onChange={setTake}
              min={1}
              max={5000}
            />
          </div>
          <Go
            quiet
            busy={ex.busy}
            disabled={(intOr(take) ?? 0) < 1 || (intOr(take) ?? 0) > 5000}
            onClick={async () => {
              const d = await ex.call(`${B}/test-data/masked-export`, "POST", {
                entity,
                take: intOr(take),
              });
              if (d)
                saveText(`masked-${entity}.json`, JSON.stringify(d, null, 2), "application/json");
            }}
          >
            Download a masked copy
          </Go>
          {ex.err && (
            <p role="alert" className="text-sm text-red-700">
              {ex.err}
            </p>
          )}
        </Panel>
        <Panel
          title="Release acceptance check"
          note="Automatic security checks, plus the manual ones a person must sign off."
        >
          <TickGroup
            legend="Manual checks a person has done"
            columns={1}
            value={signed}
            onChange={setSigned}
            options={checks.map((c) => ({ id: c, label: c }))}
          />
          <Go
            busy={run.busy}
            onClick={() => run.call(`${B}/acceptance/run`, "POST", { manualSignedOff: signed })}
          >
            Run the check
          </Go>
          {run.err && (
            <p role="alert" className="text-sm text-red-700">
              {run.err}
            </p>
          )}
          {run.data !== null && (
            <>
              <Result
                ok={result.passed === true || result.ok === true || fails.length === 0}
                yes="Ready to release"
                no="Not ready"
              />
              {fails.length > 0 && (
                <ul className="list-disc pl-5 text-sm">
                  {fails.map((f, i) => (
                    <li key={i}>{tx(f, "check", "name", "title") || JSON.stringify(f)}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Panel>
      </div>
      <Panel title="Earlier checks">
        <Loaded q={acc}>
          {() => (
            <AutoTable
              rows={rowsIn(acc.data, "runs", "history", "items")}
              caption="Earlier acceptance checks"
              max={5}
              empty="Not run yet."
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

const PARTS = [
  { id: "retention", label: "How long records are kept" },
  { id: "min", label: "What data we collect" },
  { id: "reviews", label: "Access reviews" },
  { id: "enc", label: "Encryption keys" },
  { id: "sa", label: "Service accounts" },
  { id: "release", label: "Test data and release check" },
];
export default function SecData() {
  const [part, setPart] = useState("retention");
  return (
    <div className="space-y-5">
      <Select label="Work on" value={part} onChange={setPart} options={PARTS} />
      {part === "retention" && <Retention />}
      {part === "min" && <Minimisation />}
      {part === "reviews" && <AccessReviews />}
      {part === "enc" && <Encryption />}
      {part === "sa" && <ServiceAccounts />}
      {part === "release" && <Release />}
    </div>
  );
}
