// A60 EXTN001-EXTN007, EXTN020 — extensions: register one with a guided form, see where each is in its life (registered, reviewed, approved, installed), what it asks to do,
// settings drawn from what it declares (secrets are masked), whether it fits this platform version, the security review, and a safe removal.
// Real routes (under /registry-extn44): GET|POST /extensions, GET /extensions/:key, GET|PUT /extensions/:key/permissions, GET|PUT /extensions/:key/config,
// GET /extensions/:key/compatibility, POST /extensions/:key/upgrade|review|approve|install|disable|enable|remove, GET /extensions/:key/review|removal-plan,
// GET /hooks, GET /permissions/catalogue, GET /compatibility/matrix, GET /review/queue, GET /approvals/pending, GET /extensions-removed.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  DataTable,
  Hint,
  Steps,
  Toggle,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList, NoteBox, Panel, Tally, pick, stampOf } from "../ui59";
import {
  Aside,
  Block,
  FormCard,
  LineList,
  RowGrid,
  Select,
  State,
  TickGroup,
  listIn,
  sortBy,
} from "../ui60";

const B = "/registry-extn44";
const STAGES = ["registered", "reviewed", "approved", "installed"];
const STAGE_WORDS: Record<string, string> = {
  registered: "Registered",
  reviewed: "Security review done",
  approved: "Approved",
  installed: "Installed",
  disabled: "Switched off",
  removed: "Removed",
};
const PERM_WORDS: Record<string, string> = {
  "read:courses": "Read courses and lessons",
  "read:learners": "Read learner details",
  "read:grades": "Read grades",
  "write:grades": "Change grades",
  "read:reports": "Read reports",
  "write:content": "Change lesson content",
  "send:notifications": "Send notifications",
  "call:external": "Send data to outside services",
  "manage:users": "Manage user accounts",
};
const permWord = (p: string) => PERM_WORDS[p] ?? p;
const DANGEROUS = ["write:grades", "manage:users", "call:external", "read:learners"];
const RISK_TONE = { low: "ok", medium: "warn", high: "danger" } as const;

/* ---------- register ---------- */
function Register({ onDone }: { onDone: () => void }) {
  const hooks = useGet<unknown>(`${B}/hooks`);
  const act = useAction(onDone);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [version, setVersion] = useState("1.0.0");
  const [description, setDescription] = useState("");
  const [author, setAuthor] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [perms, setPerms] = useState<string[]>([]);
  const [network, setNetwork] = useState<string[]>([]);
  const [platform, setPlatform] = useState("");
  const [cfg, setCfg] = useState<Record<string, string>[]>([]);
  const hookRows = listIn(hooks.data).map((h) => ({
    hook: pick(h, "hook"),
    needs: pick(h, "needs"),
  }));
  const needed = Array.from(
    new Set(picked.map((h) => hookRows.find((x) => x.hook === h)?.needs ?? "").filter(Boolean)),
  );
  const missing = needed.filter((n) => !perms.includes(n));
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(key.trim()))
    problems.push(
      "The key needs 3 to 41 lower-case letters, digits or dashes, starting with a letter.",
    );
  if (name.trim().length < 3) problems.push("Give it a name of at least 3 characters.");
  if (!/^\d+\.\d+\.\d+$/.test(version.trim())) problems.push("The version looks like 1.0.0.");
  if (!picked.length) problems.push("Choose at least one event it listens to.");
  for (const m of missing)
    problems.push(`An event it listens to needs the permission “${permWord(m)}”.`);
  if (perms.includes("call:external") && !network.filter((n) => n.trim()).length)
    problems.push("Sending data outside needs at least one allowed address.");
  for (const n of network.filter((x) => x.trim()))
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(n.trim()))
      problems.push(`“${n}” must be an https address with no path, like https://api.example.com.`);
  if (perms.includes("manage:users") && perms.includes("call:external"))
    problems.push("An extension cannot both manage users and send data outside.");
  const config: Record<string, unknown> = {};
  for (const r of cfg) {
    const k = (r.key ?? "").trim();
    if (!k) continue;
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k))
      problems.push(`Setting name “${k}” should be letters, digits or underscores.`);
    const f: Record<string, unknown> = {
      type: r.type || "string",
      label: (r.label ?? "").trim() || k,
      required: r.required === "true",
      secret: r.secret === "true",
    };
    if (r.type === "choice")
      f.options = (r.options ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    config[k] = f;
  }
  const body = {
    key: key.trim(),
    name: name.trim(),
    version: version.trim(),
    ...(description.trim() ? { description: description.trim() } : {}),
    ...(author.trim() ? { author: author.trim() } : {}),
    hooks: picked,
    permissions: perms,
    ...(network.filter((n) => n.trim()).length
      ? { network: network.map((n) => n.trim()).filter(Boolean) }
      : {}),
    ...(platform.trim() ? { requires: { platform: platform.trim() } } : {}),
    ...(Object.keys(config).length ? { config } : {}),
  };
  return (
    <FormCard
      title="Register an extension"
      note="This only records what the extension says it does. It cannot run until it is reviewed, approved and installed."
      submit="Register"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={problems.length > 0}
      onSubmit={() =>
        act.run(
          `${B}/extensions`,
          "POST",
          body,
          "Extension registered. Next step: run the security review.",
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Key"
          value={key}
          onChange={setKey}
          required
          max={41}
          hint="Its short unique name, such as attendance-sms."
        />
        <Field label="Name" value={name} onChange={setName} required max={80} />
        <Field label="Version" value={version} onChange={setVersion} required max={20} />
        <Field label="Author" value={author} onChange={setAuthor} max={80} />
      </div>
      <Field
        label="What it does"
        value={description}
        onChange={setDescription}
        area
        rows={2}
        max={500}
        hint="At least 20 characters scores better in the review."
      />
      <Loaded q={hooks}>
        {() => (
          <TickGroup
            legend="Events it listens to"
            options={hookRows.map((h) => ({
              id: h.hook,
              label: h.hook.replace(".", " · "),
              note: `Needs: ${permWord(h.needs)}`,
            }))}
            value={picked}
            onChange={(v) => {
              setPicked(v);
              const need = v
                .map((h) => hookRows.find((x) => x.hook === h)?.needs ?? "")
                .filter(Boolean);
              setPerms((p) => Array.from(new Set([...p, ...need])));
            }}
            columns={2}
          />
        )}
      </Loaded>
      <TickGroup
        legend="What it may do"
        options={Object.keys(PERM_WORDS).map((p) => ({
          id: p,
          label: permWord(p),
          note: DANGEROUS.includes(p) ? "Sensitive: gets a closer review" : undefined,
        }))}
        value={perms}
        onChange={setPerms}
      />
      {perms.includes("call:external") && (
        <LineList
          label="Outside addresses it may reach"
          items={network}
          onChange={setNetwork}
          placeholder="https://api.example.com"
          addLabel="Add an address"
          max={10}
        />
      )}
      <Field
        label="Works with platform versions"
        value={platform}
        onChange={setPlatform}
        hint="Optional, for example >=1.40.0 <2.0.0"
      />
      <RowGrid
        label="Settings it needs"
        hint="People fill these in after installing. Secret values are encrypted and never shown again."
        columns={[
          { key: "key", head: "Name", placeholder: "apiKey" },
          { key: "label", head: "Label", placeholder: "API key" },
          {
            key: "type",
            head: "Kind",
            type: "select",
            options: [
              { id: "string", label: "Text" },
              { id: "number", label: "Number" },
              { id: "boolean", label: "Yes or no" },
              { id: "choice", label: "A choice" },
            ],
          },
          { key: "options", head: "Choices", placeholder: "a, b, c" },
          { key: "required", head: "Needed", type: "tick" },
          { key: "secret", head: "Secret", type: "tick" },
        ]}
        rows={cfg}
        onChange={setCfg}
        blank={{
          key: "",
          label: "",
          type: "string",
          options: "",
          required: "false",
          secret: "false",
        }}
        max={20}
        addLabel="Add a setting"
      />
      {problems.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-ink/70">
          {problems.slice(0, 6).map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
    </FormCard>
  );
}

/* ---------- one extension ---------- */
function PermissionsTab({ keyName, onChanged }: { keyName: string; onChanged: () => void }) {
  const q = useGet<Rec>(`${B}/extensions/${encodeURIComponent(keyName)}/permissions`);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const [sel, setSel] = useState<string[] | null>(null);
  const d = q.data ?? {};
  const requested = asArr<string>(d, "requested").map(String);
  const granted = asArr<string>(d, "granted").map(String);
  const risk = rec(d.risk);
  const chosen = sel ?? granted;
  const level = str(risk.level, "low") as keyof typeof RISK_TONE;
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Banner tone={RISK_TONE[level] ?? "neutral"} title={`Risk: ${level}`}>
            {asArr<string>(risk, "dangerous").length
              ? `Sensitive access requested: ${asArr<string>(risk, "dangerous").map(permWord).join(", ")}.`
              : "It asks for nothing sensitive."}
          </Banner>
          <Meter
            value={num(risk.score)}
            max={100}
            label={`Risk score ${num(risk.score)} out of 100`}
            tone={RISK_TONE[level] ?? "neutral"}
          />
          <TickGroup
            legend="Permissions you grant"
            hint="You can only grant what it asked for."
            options={requested.map((p) => ({
              id: p,
              label: permWord(p),
              note: DANGEROUS.includes(p) ? "Sensitive" : undefined,
            }))}
            value={chosen.filter((p) => requested.includes(p))}
            onChange={setSel}
          />
          {asArr<string>(d, "missing").length > 0 && (
            <Hint>
              Not granted yet: {asArr<string>(d, "missing").map(permWord).join(", ")}. Hooks that
              need these will not run.
            </Hint>
          )}
          <div className="flex items-center gap-3">
            <Go
              onClick={() =>
                act.run(
                  `${B}/extensions/${encodeURIComponent(keyName)}/permissions`,
                  "PUT",
                  { permissions: chosen },
                  "Permissions saved.",
                )
              }
              busy={act.busy}
              disabled={sel === null}
            >
              Save permissions
            </Go>
            <Notice msg={act.msg} err={act.err} />
          </div>
        </div>
      )}
    </Loaded>
  );
}

function ConfigTab({ keyName }: { keyName: string }) {
  const q = useGet<Rec>(`${B}/extensions/${encodeURIComponent(keyName)}/config`);
  const act = useAction(q.reload);
  const [vals, setVals] = useState<Record<string, string>>({});
  const schema = rec(q.data?.schema);
  const cur = rec(q.data?.config);
  const problems = asArr<string>(q.data, "problems").map(String);
  const keys = Object.keys(schema);
  const send = () => {
    const out: Record<string, unknown> = {};
    for (const [k, raw] of Object.entries(vals)) {
      const f = rec(schema[k]);
      if (str(f.type) === "number") {
        if (raw.trim() === "") continue;
        out[k] = Number(raw);
      } else if (str(f.type) === "boolean") out[k] = raw === "true";
      else out[k] = raw;
    }
    return act
      .run(
        `${B}/extensions/${encodeURIComponent(keyName)}/config`,
        "PUT",
        { values: out },
        "Settings saved.",
      )
      .then((ok) => {
        if (ok) setVals({});
        return ok;
      });
  };
  return (
    <Loaded q={q}>
      {() =>
        keys.length === 0 ? (
          <p className="text-sm text-ink/60">This extension has no settings.</p>
        ) : (
          <div className="space-y-3">
            {problems.length > 0 && (
              <Banner tone="warn" title="Settings still needed">
                <ul className="list-disc pl-5">
                  {problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </Banner>
            )}
            {keys.map((k) => {
              const f = rec(schema[k]);
              const type = str(f.type);
              const shown = vals[k] ?? (bool(f.secret) ? "" : str(cur[k]));
              const set = (v: string) => setVals((x) => ({ ...x, [k]: v }));
              const label = `${str(f.label, k)}${bool(f.required) ? " *" : ""}`;
              if (type === "boolean")
                return (
                  <Toggle
                    key={k}
                    label={label}
                    on={(vals[k] ?? str(cur[k])) === "true"}
                    onChange={(v) => set(String(v))}
                  />
                );
              if (type === "choice")
                return (
                  <Select
                    key={k}
                    label={label}
                    value={shown}
                    onChange={set}
                    none="Choose…"
                    options={asArr<string>(f, "options").map((o) => ({
                      id: String(o),
                      label: String(o),
                    }))}
                  />
                );
              return (
                <Field
                  key={k}
                  label={label}
                  value={shown}
                  type={bool(f.secret) ? "password" : type === "number" ? "number" : "text"}
                  onChange={set}
                  hint={
                    bool(f.secret)
                      ? str(cur[k])
                        ? "A value is saved. Type a new one to replace it."
                        : "Stored encrypted and never shown again."
                      : undefined
                  }
                />
              );
            })}
            <div className="flex items-center gap-3">
              <Go onClick={send} busy={act.busy} disabled={Object.keys(vals).length === 0}>
                Save settings
              </Go>
              <Notice msg={act.msg} err={act.err} />
            </div>
          </div>
        )
      }
    </Loaded>
  );
}

function FitTab({ keyName }: { keyName: string }) {
  const q = useGet<Rec>(`${B}/extensions/${encodeURIComponent(keyName)}/compatibility`);
  const review = useGet<Rec>(`${B}/extensions/${encodeURIComponent(keyName)}/review`);
  const act = useAction(review.reload);
  return (
    <div className="space-y-3">
      <Loaded q={q}>
        {() => (
          <Banner
            tone={bool(q.data?.compatible) ? "ok" : "danger"}
            title={
              bool(q.data?.compatible) ? "It fits this platform" : "It does not fit this platform"
            }
          >
            {str(q.data?.reason)} The platform is version {str(q.data?.platform)}.
          </Banner>
        )}
      </Loaded>
      <Loaded q={review}>
        {() => (
          <Panel
            title="Security review"
            action={
              <Go
                quiet
                onClick={() =>
                  act.run(
                    `${B}/extensions/${encodeURIComponent(keyName)}/review`,
                    "POST",
                    undefined,
                    "Review done.",
                  )
                }
                busy={act.busy}
              >
                Run the review
              </Go>
            }
          >
            <Tally
              items={[
                {
                  k: "Verdict",
                  v: str(review.data?.verdict) || "Not reviewed",
                  tone:
                    str(review.data?.verdict) === "reject"
                      ? "danger"
                      : str(review.data?.verdict) === "approve"
                        ? "ok"
                        : "warn",
                },
                {
                  k: "Stage",
                  v: STAGE_WORDS[str(review.data?.status)] ?? str(review.data?.status),
                },
              ]}
            />
            {str(review.data?.notes) && (
              <ul className="list-disc pl-5 text-sm">
                {str(review.data?.notes)
                  .split(/\n|;\s*/)
                  .filter(Boolean)
                  .map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
              </ul>
            )}
            <Notice msg={act.msg} err={act.err} />
          </Panel>
        )}
      </Loaded>
    </div>
  );
}

function RemoveTab({ keyName, onChanged }: { keyName: string; onChanged: () => void }) {
  const q = useGet<Rec>(`${B}/extensions/${encodeURIComponent(keyName)}/removal-plan`);
  const act = useAction(onChanged);
  const [confirm, setConfirm] = useState("");
  const blocked = bool(q.data?.blocked);
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          {blocked && (
            <Banner tone="danger" title="Other extensions depend on this one">
              <ul className="list-disc pl-5">
                {asArr<string>(q.data, "blockers").map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </Banner>
          )}
          <Aside title="If you remove it">
            <ol className="list-decimal pl-5">
              {asArr<string>(q.data, "steps").map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </Aside>
          <NoteBox
            labelText={`To confirm, type ${keyName} and then say why`}
            submit="Remove it for good"
            danger
            min={5}
            busy={act.busy}
            hint="The reason is kept in the audit trail."
            onSubmit={async (reason) => {
              if (confirm !== keyName) return;
              await act.run(
                `${B}/extensions/${encodeURIComponent(keyName)}/remove`,
                "POST",
                { confirmKey: confirm, reason },
                "Extension removed.",
              );
            }}
          />
          <Field
            label="Type the key to confirm"
            value={confirm}
            onChange={setConfirm}
            placeholder={keyName}
          />
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </Loaded>
  );
}

function Detail({ row, onChanged }: { row: Rec; onChanged: () => void }) {
  const k = pick(row, "key");
  const full = useGet<Rec>(`${B}/extensions/${encodeURIComponent(k)}`);
  const act = useAction(() => {
    full.reload();
    onChanged();
  });
  const [part, setPart] = useState("about");
  const status = str(full.data?.status ?? row.status);
  const manifest = rec(full.data?.manifest);
  const flow = STAGES.indexOf(status);
  const parts = [
    { id: "about", label: "About" },
    { id: "perm", label: "Permissions" },
    { id: "cfg", label: "Settings" },
    { id: "fit", label: "Fit and review" },
    { id: "rm", label: "Remove" },
  ];
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Steps
          items={STAGES.map((s, i) => ({
            id: s,
            title: STAGE_WORDS[s],
            state:
              status === "disabled"
                ? i < 3
                  ? "done"
                  : "locked"
                : i < flow
                  ? "done"
                  : i === flow
                    ? "current"
                    : "open",
          }))}
        />
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <State
              tone={status === "installed" ? "ok" : status === "disabled" ? "warn" : "neutral"}
            >
              {STAGE_WORDS[status] ?? status}
            </State>
            {status === "registered" && (
              <Go
                onClick={() =>
                  act.run(
                    `${B}/extensions/${encodeURIComponent(k)}/review`,
                    "POST",
                    undefined,
                    "Security review done.",
                  )
                }
                busy={act.busy}
              >
                Run security review
              </Go>
            )}
            {status === "reviewed" && (
              <TwoStep
                label="Approve"
                sure="Yes, approve"
                onYes={() =>
                  act.run(
                    `${B}/extensions/${encodeURIComponent(k)}/approve`,
                    "POST",
                    {},
                    "Approved.",
                  )
                }
              />
            )}
            {status === "approved" && (
              <TwoStep
                label="Install"
                sure="Yes, install"
                onYes={() =>
                  act.run(
                    `${B}/extensions/${encodeURIComponent(k)}/install`,
                    "POST",
                    undefined,
                    "Installed.",
                  )
                }
              />
            )}
            {status === "installed" && <DisableBox keyName={k} act={act} />}
            {status === "disabled" && (
              <Go
                onClick={() =>
                  act.run(
                    `${B}/extensions/${encodeURIComponent(k)}/enable`,
                    "POST",
                    undefined,
                    "Switched on again.",
                  )
                }
                busy={act.busy}
              >
                Switch on again
              </Go>
            )}
          </div>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Extension sections">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "about" && (
        <Loaded q={full}>
          {() => (
            <div className="space-y-2 text-sm">
              <p>{str(manifest.description) || "No description given."}</p>
              <Tally
                items={[
                  { k: "Author", v: str(manifest.author) || "Not given" },
                  { k: "Version", v: str(full.data?.version) },
                  { k: "Registered", v: stampOf(full.data?.createdAt) },
                ]}
              />
              <p className="text-xs uppercase tracking-wide text-ink/55">Listens to</p>
              <ul className="flex flex-wrap gap-1">
                {asArr<string>(manifest, "hooks").map((h) => (
                  <li key={h} className="border border-line bg-white px-2 py-0.5 text-xs">
                    {h}
                  </li>
                ))}
              </ul>
              {asArr<string>(manifest, "network").length > 0 && (
                <p className="text-xs">
                  May reach: {asArr<string>(manifest, "network").join(", ")}
                </p>
              )}
            </div>
          )}
        </Loaded>
      )}
      {part === "perm" && <PermissionsTab keyName={k} onChanged={onChanged} />}
      {part === "cfg" && <ConfigTab keyName={k} />}
      {part === "fit" && <FitTab keyName={k} />}
      {part === "rm" && <RemoveTab keyName={k} onChanged={onChanged} />}
    </div>
  );
}

function DisableBox({ keyName, act }: { keyName: string; act: ReturnType<typeof useAction> }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Go quiet onClick={() => setOpen(true)}>
        Switch off
      </Go>
    );
  return (
    <div className="w-full">
      <NoteBox
        labelText="Why are you switching it off?"
        submit="Switch off"
        danger
        min={5}
        busy={act.busy}
        onSubmit={async (reason) => {
          if (
            await act.run(
              `${B}/extensions/${encodeURIComponent(keyName)}/disable`,
              "POST",
              { reason },
              "Switched off.",
            )
          )
            setOpen(false);
        }}
      />
    </div>
  );
}

/* ---------- list ---------- */
export default function ExtensionsPanel() {
  const q = useGet<unknown>(`${B}/extensions`);
  const queue = useGet<unknown>(`${B}/review/queue`);
  const pending = useGet<unknown>(`${B}/approvals/pending`);
  const gone = useGet<unknown>(`${B}/extensions-removed`);
  const matrix = useGet<unknown>(`${B}/compatibility/matrix`);
  const reload = () => {
    q.reload();
    queue.reload();
    pending.reload();
    gone.reload();
    matrix.reload();
  };
  const [open, setOpen] = useState("");
  const [filter, setFilter] = useState("all");
  const [add, setAdd] = useState(false);
  const rows = sortBy(listIn(q.data), "name");
  const shown = rows.filter((r) => filter === "all" || pick(r, "status") === filter);
  const counts = (s: string) => rows.filter((r) => pick(r, "status") === s).length;
  const toReview = listIn(queue.data).length;
  const toApprove = listIn(pending.data).length;
  const unfit = useMemo(
    () => listIn(matrix.data).filter((m) => m.compatible === false),
    [matrix.data],
  );
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Extensions" value={rows.length} />
        <Figure label="Installed" value={counts("installed")} tone="ok" />
        <Figure label="Waiting for review" value={toReview} tone={toReview ? "warn" : "ok"} />
        <Figure label="Waiting for approval" value={toApprove} tone={toApprove ? "warn" : "ok"} />
      </FigureRow>
      {unfit.length > 0 && (
        <Banner tone="danger" title="Some extensions do not fit this platform version">
          {unfit.map((u) => pick(u, "key")).join(", ")}
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {["all", "registered", "reviewed", "approved", "installed", "disabled"].map((s) => (
          <Chip
            key={s}
            on={filter === s}
            onClick={() => setFilter(s)}
            count={s === "all" ? rows.length : counts(s)}
          >
            {s === "all" ? "All" : STAGE_WORDS[s]}
          </Chip>
        ))}
        <Go onClick={() => setAdd(!add)}>{add ? "Close" : "Register an extension"}</Go>
      </div>
      {add && (
        <Register
          onDone={() => {
            reload();
            setAdd(false);
          }}
        />
      )}
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={shown}
            empty="No extensions match."
            title={(r) => `${pick(r, "name")} ${pick(r, "version")}`}
            status={(r) => pick(r, "status")}
            meta={(r) => [
              { k: "Key", v: pick(r, "key") },
              { k: "Review", v: pick(r, "verdict") || "Not done" },
              { k: "Events", v: asArr<string>(r, "hooks").length },
            ]}
            actions={(r) => (
              <Go quiet onClick={() => setOpen(open === pick(r, "key") ? "" : pick(r, "key"))}>
                {open === pick(r, "key") ? "Close" : "Open"}
              </Go>
            )}
            body={(r) => (open === pick(r, "key") ? <Detail row={r} onChanged={reload} /> : null)}
          />
        )}
      </Loaded>
      <Block title="Removed extensions" hint="Kept for the record. They cannot be brought back.">
        <Loaded q={gone}>
          {() => (
            <DataTable
              caption="Removed extensions"
              rows={listIn(gone.data)}
              rowKey={(r, i) => pick(r, "key") || String(i)}
              empty="Nothing has been removed."
              pageSize={8}
              columns={[
                {
                  key: "n",
                  head: "Name",
                  cell: (r) => pick(r, "name"),
                  sort: (r) => pick(r, "name"),
                },
                { key: "k", head: "Key", cell: (r) => pick(r, "key") },
                { key: "v", head: "Version", cell: (r) => pick(r, "version") },
                {
                  key: "t",
                  head: "Removed",
                  cell: (r) => stampOf(r.removedAt),
                  sort: (r) => str(r.removedAt),
                },
              ]}
            />
          )}
        </Loaded>
      </Block>
    </div>
  );
}
