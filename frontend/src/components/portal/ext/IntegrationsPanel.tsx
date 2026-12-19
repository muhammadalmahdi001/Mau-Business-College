// A60 EXTN008-EXTN012 — outside services the college connects to (student systems, payments, video, e-mail, SMS): register one, check it answers, switch it on or pause it, remove it.
// Real routes (under /registry-extn44): GET|POST /integrations, PUT /integrations/:key/status, POST /integrations/:key/check, DELETE /integrations/:key.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, bool, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList, pick, stampOf } from "../ui59";
import { Aside, FormCard, LineList, Select, State, listIn, sortBy } from "../ui60";

const B = "/registry-extn44";
const KINDS = [
  { id: "sis", label: "Student information system" },
  { id: "payment", label: "Payments" },
  { id: "video", label: "Video classes" },
  { id: "identity", label: "Sign-in or identity" },
  { id: "email", label: "E-mail" },
  { id: "sms", label: "Text messages" },
  { id: "storage", label: "File storage" },
  { id: "analytics", label: "Analytics" },
  { id: "other", label: "Something else" },
];
const AUTH = [
  { id: "none", label: "No sign-in needed" },
  { id: "api_key", label: "An API key" },
  { id: "oauth2", label: "OAuth 2" },
  { id: "basic", label: "User name and password" },
  { id: "hmac", label: "A signed request (HMAC)" },
];
const kindWord = (k: string) => KINDS.find((x) => x.id === k)?.label ?? k;

export default function IntegrationsPanel() {
  const q = useGet<unknown>(`${B}/integrations`);
  const act = useAction(q.reload);
  const probe = useCall<Rec>();
  const [filter, setFilter] = useState("all");
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("sis");
  const [endpoint, setEndpoint] = useState("");
  const [auth, setAuth] = useState("api_key");
  const [scopes, setScopes] = useState<string[]>([]);
  const [checked, setChecked] = useState<Record<string, string>>({});
  const rows = sortBy(listIn(q.data), "name");
  const shown = rows.filter((r) => filter === "all" || pick(r, "status") === filter);
  const count = (s: string) => rows.filter((r) => pick(r, "status") === s).length;
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(key.trim()))
    problems.push("The key needs 3 to 41 lower-case letters, digits or dashes.");
  if (name.trim().length < 3) problems.push("Give the integration a name.");
  if (endpoint.trim() && !/^https:\/\//i.test(endpoint.trim()))
    problems.push("The address must start with https://");
  const check = async (k: string) => {
    const r = await probe.call(`${B}/integrations/${encodeURIComponent(k)}/check`, "POST");
    if (r) {
      setChecked((c) => ({
        ...c,
        [k]: bool(r.ok)
          ? `Answered in ${num(r.ms)} ms (status ${num(r.status)}).`
          : `Did not answer properly (status ${num(r.status) || "none"}).`,
      }));
      q.reload();
    }
  };
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Connections" value={rows.length} />
        <Figure label="Active" value={count("active")} tone="ok" />
        <Figure
          label="Paused"
          value={count("paused")}
          tone={count("paused") ? "warn" : undefined}
        />
        <Figure label="Drafts" value={count("draft")} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
            {["all", "active", "paused", "draft"].map((s) => (
              <Chip
                key={s}
                on={filter === s}
                onClick={() => setFilter(s)}
                count={s === "all" ? rows.length : count(s)}
              >
                {s === "all" ? "All" : s[0].toUpperCase() + s.slice(1)}
              </Chip>
            ))}
          </div>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={shown}
                empty="No outside services are connected."
                title={(r) => pick(r, "name")}
                status={(r) => pick(r, "status")}
                meta={(r) => [
                  { k: "Kind", v: kindWord(pick(r, "kind")) },
                  {
                    k: "Sign-in",
                    v: AUTH.find((a) => a.id === pick(r, "authMode"))?.label ?? pick(r, "authMode"),
                  },
                  { k: "Address", v: pick(r, "endpoint") || "None" },
                  {
                    k: "Last check",
                    v: pick(r, "health")
                      ? (typeof rec(r.health) === "object"
                          ? str(rec(r.health).state ?? rec(r.health).status ?? rec(r.health).label)
                          : str(r.health)) || "Not checked"
                      : "Not checked",
                  },
                ]}
                body={(r) =>
                  checked[pick(r, "key")] ? (
                    <p className="text-sm">{checked[pick(r, "key")]}</p>
                  ) : null
                }
                actions={(r) => {
                  const k = pick(r, "key");
                  const st = pick(r, "status");
                  return (
                    <>
                      {pick(r, "endpoint") && (
                        <Go quiet onClick={() => check(k)} busy={probe.busy}>
                          Check it answers
                        </Go>
                      )}
                      {st !== "active" && (
                        <Go
                          onClick={() =>
                            act.run(
                              `${B}/integrations/${encodeURIComponent(k)}/status`,
                              "PUT",
                              { status: "active" },
                              "Switched on.",
                            )
                          }
                          busy={act.busy}
                        >
                          Switch on
                        </Go>
                      )}
                      {st === "active" && (
                        <Go
                          quiet
                          onClick={() =>
                            act.run(
                              `${B}/integrations/${encodeURIComponent(k)}/status`,
                              "PUT",
                              { status: "paused" },
                              "Paused.",
                            )
                          }
                          busy={act.busy}
                        >
                          Pause
                        </Go>
                      )}
                      {st !== "active" && (
                        <TwoStep
                          label="Remove"
                          danger
                          sure="Yes, remove"
                          onYes={() =>
                            act.run(
                              `${B}/integrations/${encodeURIComponent(k)}`,
                              "DELETE",
                              undefined,
                              "Removed.",
                            )
                          }
                        />
                      )}
                    </>
                  );
                }}
              />
            )}
          </Loaded>
          {probe.err && <Banner tone="danger">{probe.err}</Banner>}
          <Notice msg={act.msg} err={act.err} />
          <Hint>
            A connection with an address must pass a check before it can be switched on. Pause one
            before removing it.
          </Hint>
        </div>
        <FormCard
          title="Connect a service"
          submit="Add connection"
          busy={act.busy}
          disabled={problems.length > 0}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/integrations`,
              "POST",
              {
                key: key.trim(),
                name: name.trim(),
                kind,
                authMode: auth,
                ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
                ...(scopes.filter((s) => s.trim()).length
                  ? { scopes: scopes.map((s) => s.trim()).filter(Boolean) }
                  : {}),
              },
              "Connection added as a draft.",
            );
            if (ok) {
              setKey("");
              setName("");
              setEndpoint("");
              setScopes([]);
            }
          }}
        >
          <Field
            label="Key"
            value={key}
            onChange={setKey}
            required
            max={41}
            hint="Short unique name, like mpesa-pay."
          />
          <Field label="Name" value={name} onChange={setName} required max={80} />
          <Select label="What it is for" value={kind} onChange={setKind} options={KINDS} />
          <Field
            label="Address"
            value={endpoint}
            onChange={setEndpoint}
            placeholder="https://api.example.com/health"
            hint="Must be https. Leave empty if there is nothing to check."
          />
          <Select label="How we sign in" value={auth} onChange={setAuth} options={AUTH} />
          <LineList
            label="What we may ask for"
            items={scopes}
            onChange={setScopes}
            max={20}
            addLabel="Add a permission"
          />
          {problems.length > 0 && <Hint>{problems[0]}</Hint>}
        </FormCard>
      </div>
      <Aside>
        Secrets such as API keys are not entered here. They go in the settings of the extension that
        uses the connection, where they are encrypted.
      </Aside>
      <State tone="neutral">Last updated {stampOf(new Date().toISOString())}</State>
    </div>
  );
}
