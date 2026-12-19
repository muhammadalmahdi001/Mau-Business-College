// B3 DIR-025 — set limits on what may be delegated and read the log of delegations that broke them.
// Routes called: GET /registry-b3-workflow/delegation-limits{,/breaches,/categories}, GET /people?q=; POST /delegation-limits, /delegation-limits/:id/remove
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when, words } from "../ui51";
import { Card, Check, Field, TwoStep } from "../ui56";
import { Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, NumberBox, SelectField, toNumberOrNull } from "../b3shared";

const BASE = "/registry-b3-workflow";
type Limit = {
  id: string;
  scope: string;
  appliesTo: string;
  summary: string[];
  reason: string;
  active: boolean;
  setBy: string;
  createdAt: string;
  supersededAt: string | null;
};
type Breach = {
  id: string;
  delegator: string;
  delegate: string;
  rule: string;
  detail: string;
  blocked: boolean;
  at: string;
};
const ROLES = [
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "HR_OFFICER",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "ICT_ADMIN",
  "EXAMINATION_OFFICER",
  "ADMISSIONS_OFFICER",
].map((r) => ({ id: r, label: words(r.toLowerCase()) }));
const TABS = [
  { id: "limits", label: "Current limits" },
  { id: "set", label: "Set a limit" },
  { id: "breaches", label: "Breach log" },
];

export default function DelegationLimitsScreen() {
  const [tab, setTab] = useState("limits");
  const limits = useGet<Limit[]>(`${BASE}/delegation-limits`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Delegation limits"
        intro="Decide how long, how much and what kinds of approval anyone may hand to a colleague. A limit for a person beats one for a role, which beats the default."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Delegation limits" />
      {tab === "limits" && (
        <TabPanel id="limits">
          <LimitList q={limits} />
        </TabPanel>
      )}
      {tab === "set" && (
        <TabPanel id="set">
          <SetLimit
            onSaved={() => {
              limits.reload();
              setTab("limits");
            }}
          />
        </TabPanel>
      )}
      {tab === "breaches" && (
        <TabPanel id="breaches">
          <Breaches />
        </TabPanel>
      )}
    </div>
  );
}

function LimitList({ q }: { q: ReturnType<typeof useGet<Limit[]>> }) {
  const act = useAction(q.reload);
  return (
    <Loaded
      q={q}
      empty={<Empty>No limits are set. Anyone may delegate any approval for up to 90 days.</Empty>}
    >
      {(rows) => (
        <>
          {rows.length === 0 ? (
            <Empty>No limits are set. Anyone may delegate any approval for up to 90 days.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((l) => (
                <li key={l.id}>
                  <Card title={l.appliesTo} tone={l.active ? "neutral" : "neutral"}>
                    <p className="text-sm">
                      <ToneBadge
                        text={l.active ? "In force" : "Replaced"}
                        tone={l.active ? "ok" : "neutral"}
                      />{" "}
                      set by {l.setBy} · {when(l.createdAt)}
                    </p>
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {l.summary.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-ink/65">Why: {l.reason}</p>
                    {l.active && (
                      <div className="mt-2">
                        <TwoStep
                          danger
                          label="Remove this limit"
                          sure="Yes, remove"
                          onYes={() =>
                            void act.run(
                              `${BASE}/delegation-limits/${l.id}/remove`,
                              "POST",
                              undefined,
                              "Limit removed.",
                            )
                          }
                        />
                      </div>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Notice msg={act.msg} err={act.err} />
        </>
      )}
    </Loaded>
  );
}

function SetLimit({ onSaved }: { onSaved: () => void }) {
  const cats = useGet<string[]>(`${BASE}/delegation-limits/categories`);
  const [scope, setScope] = useState("default");
  const [role, setRole] = useState("");
  const [person, setPerson] = useState<Person | null>(null);
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("");
  const [blocked, setBlocked] = useState<string[]>([]);
  const [off, setOff] = useState(false);
  const [reason, setReason] = useState("");
  const act = useAction(onSaved);
  const set =
    toNumberOrNull(amount) !== null || toNumberOrNull(days) !== null || blocked.length > 0 || off;
  const whoOk =
    scope === "default" || (scope === "role" && role !== "") || (scope === "user" && !!person);
  const why = !whoOk
    ? "Choose who the limit is for."
    : !set
      ? "Set at least one limit."
      : reason.trim().length < 10
        ? "Give a reason of at least 10 characters."
        : "";
  const toggle = (c: string) =>
    setBlocked((b) => (b.includes(c) ? b.filter((x) => x !== c) : [...b, c]));
  return (
    <div className="space-y-4">
      <SelectField
        label="Who is this limit for?"
        value={scope}
        onChange={(v) => {
          setScope(v);
          setPerson(null);
        }}
        options={[
          { id: "default", label: "Everyone (the default)" },
          { id: "role", label: "One role" },
          { id: "user", label: "One person" },
        ]}
      />
      {scope === "role" && (
        <SelectField
          label="Role"
          value={role}
          onChange={setRole}
          options={ROLES}
          blank="Choose a role"
        />
      )}
      {scope === "user" && (
        <div>
          <p className="text-sm font-medium">Person: {person?.name ?? "not chosen"}</p>
          <StaffPicker base={BASE} onPick={setPerson} picked={person?.id} />
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <NumberBox
          label="Largest amount a delegate may decide"
          value={amount}
          onChange={setAmount}
          hint="Leave empty for no amount limit."
        />
        <NumberBox
          label="Longest delegation, in days"
          value={days}
          onChange={setDays}
          min={1}
          max={365}
          hint="Leave empty to keep the standard 90-day maximum."
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Kinds of approval that cannot be delegated</legend>
        <Loaded q={cats}>
          {(list) => (
            <div className="grid gap-1 md:grid-cols-2">
              {list.map((c) => (
                <Check
                  key={c}
                  label={words(c)}
                  checked={blocked.includes(c)}
                  onChange={() => toggle(c)}
                />
              ))}
            </div>
          )}
        </Loaded>
        <Check
          label="Switch delegation off completely"
          checked={off}
          onChange={(v) => {
            setOff(v);
            if (v) setBlocked(["*"]);
            else setBlocked((b) => b.filter((x) => x !== "*"));
          }}
        />
      </fieldset>
      <Field
        label="Why is this limit needed?"
        value={reason}
        onChange={setReason}
        area
        rows={2}
        max={500}
      />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/delegation-limits`,
            "POST",
            {
              scope,
              role: scope === "role" ? role : null,
              userId: scope === "user" ? (person?.id ?? null) : null,
              maxAmount: toNumberOrNull(amount),
              maxDays: toNumberOrNull(days),
              blockedCategories: off ? ["*"] : blocked,
              reason,
            },
            "Limit saved. It replaces any earlier limit for the same group.",
          )
        }
      >
        Save limit
      </ActionButton>
      <Notice msg={act.msg} err={act.err} />
      <Hint>
        Existing delegations keep running. The limit applies to new ones and to every approval a
        delegate makes from now on.
      </Hint>
    </div>
  );
}

function Breaches() {
  const q = useGet<Breach[]>(`${BASE}/delegation-limits/breaches?days=90`);
  return (
    <Loaded q={q} empty={<Empty>No limit has been broken in the last 90 days.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No limit has been broken in the last 90 days.</Empty>
        ) : (
          <ul className="divide-y divide-line border border-line bg-white text-sm">
            {rows.map((b) => (
              <li key={b.id} className="p-3">
                <p className="font-medium">
                  {b.delegator}
                  {b.delegate ? ` → ${b.delegate}` : ""}{" "}
                  <ToneBadge
                    text={b.blocked ? "Blocked" : "Allowed"}
                    tone={b.blocked ? "danger" : "warn"}
                  />
                </p>
                <p>{b.detail}</p>
                <p className="text-xs text-ink/60">{when(b.at)}</p>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
