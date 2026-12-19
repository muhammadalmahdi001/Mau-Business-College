// A38 PRV002/007/008/009/013/017/022/023/029 — the learner's privacy centre: what we collect and why, my privacy choices, who I let see my results, who else handles my data, asking for deletion,
// withdrawing consent, AI features and chat history. Every control calls its own endpoint under /registry-prv38.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/accessibility", label: "Accessibility" },
  { to: "/student/privacy", label: "Privacy Centre" },
  { to: "/student/support", label: "Help & Support" },
];
type Settings = {
  showInDirectory: boolean;
  shareWithGuardian: boolean;
  shareWithEmployers: boolean;
  allowAnalytics: boolean;
  allowMarketing: boolean;
};
const LABELS: Record<keyof Settings, string> = {
  showInDirectory: "Show me in the class directory",
  shareWithGuardian: "Let my guardian see my progress (they are added separately by the registry)",
  shareWithEmployers: "Let me share my results with employers (you still choose each one)",
  allowAnalytics: "Use my activity to improve the college's learning tools",
  allowMarketing: "Send me news and offers by email",
};
type Notice = { formKey: string; title: string; items: number };
type NoticeFull = {
  title: string;
  whatWeAsk: { item: string; why: string; because: string; optional: boolean }[];
  yourRights: string[];
};
type Grant = {
  id: string;
  recipientRef: string;
  recipientType: string;
  categories: string[];
  purpose: string;
  expiresAt: string;
  active: boolean;
};
type Proc = {
  organisations: {
    name: string;
    whatTheyDo: string;
    dataCategories: string[];
    country: string;
    agreementInForce: boolean;
  }[];
};
type Ai = {
  feature: string;
  provider: string;
  dataUsed: string[];
  keptFor: string;
  canOptOut: boolean;
  optedOut: boolean;
}[];
type Del = {
  id: string;
  status: string;
  scopes: { scope: string; willBeDeleted: boolean; note: string }[];
  decisionNote: string | null;
  result: { scope: string; outcome: string }[] | null;
}[];
const SCOPES = [
  ["ai_chats", "My support chat history"],
  ["saved_views", "My saved views and preferences"],
  ["sharing_grants", "Permissions I gave"],
  ["ai_opt_outs", "My AI choices"],
  ["support_tickets", "Support tickets"],
  ["academic_record", "Academic record"],
  ["finance_record", "Fee and payment records"],
];

export default function StudentPrivacyCentre() {
  const userName = useCurrentUserName();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [notice, setNotice] = useState<NoticeFull | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [procs, setProcs] = useState<Proc | null>(null);
  const [ai, setAi] = useState<Ai>([]);
  const [dels, setDels] = useState<Del>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [g, setG] = useState({
    recipientType: "employer",
    recipientRef: "",
    purpose: "",
    days: 30,
    categories: ["grades"] as string[],
  });
  const [scopes, setScopes] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const base = "/registry-prv38";
  const say = (e: unknown, ok?: string) => setMsg(e instanceof Error ? e.message : (ok ?? null));
  const load = useCallback(() => {
    apiFetch<Settings>(`${base}/settings`)
      .then(setSettings)
      .catch(() => undefined);
    apiFetch<Notice[]>(`${base}/notices`)
      .then(setNotices)
      .catch(() => undefined);
    apiFetch<Grant[]>(`${base}/sharing`)
      .then(setGrants)
      .catch(() => undefined);
    apiFetch<Proc>(`${base}/processors`)
      .then(setProcs)
      .catch(() => undefined);
    apiFetch<Ai>(`${base}/ai`)
      .then(setAi)
      .catch(() => undefined);
    apiFetch<Del>(`${base}/deletion/mine`)
      .then(setDels)
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  const toggle = async (k: keyof Settings) => {
    if (!settings) return;
    try {
      setSettings(
        await apiFetch<Settings>(`${base}/settings`, {
          method: "POST",
          body: JSON.stringify({ [k]: !settings[k] }),
        }),
      );
      say(null, "Saved.");
      load();
    } catch (e) {
      say(e);
    }
  };
  const act = async (path: string, init: RequestInit, ok: string) => {
    try {
      await apiFetch(`${base}${path}`, init);
      say(null, ok);
      load();
    } catch (e) {
      say(e);
    }
  };
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="text-2xl font-semibold">Privacy Centre</h1>
      {msg && (
        <p role="status" className="my-2 rounded-sm bg-navy/[0.06] p-2 text-sm">
          {msg}
        </p>
      )}
      <PortalSection title="My privacy choices">
        {settings && (
          <ul className="space-y-2">
            {(Object.keys(LABELS) as (keyof Settings)[]).map((k) => (
              <li key={k}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={settings[k]}
                    onChange={() => toggle(k)}
                    className="mt-1"
                  />
                  <span>{LABELS[k]}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {["marketing", "sharing", "analytics", "ai", "*"].map((c) => (
            <button
              key={c}
              type="button"
              className="rounded-sm border border-navy/30 px-2 py-1"
              onClick={() =>
                act(
                  "/consent/withdraw",
                  { method: "POST", body: JSON.stringify({ category: c }) },
                  `Consent withdrawn for ${c === "*" ? "everything" : c}.`,
                )
              }
            >
              Withdraw consent: {c === "*" ? "everything" : c}
            </button>
          ))}
        </div>
      </PortalSection>
      <PortalSection title="What we collect and why">
        <ul className="text-sm">
          {notices.map((n) => (
            <li key={n.formKey}>
              <button
                type="button"
                className="underline"
                onClick={() =>
                  apiFetch<NoticeFull>(`${base}/notices/${n.formKey}`).then(setNotice).catch(say)
                }
              >
                {n.title}
              </button>{" "}
              <span className="text-ink/60">({n.items} items)</span>
            </li>
          ))}
          {notices.length === 0 && <li className="text-ink/60">No notices published yet.</li>}
        </ul>
        {notice && (
          <div className="mt-3 rounded-sm bg-white p-3 text-sm">
            <h3 className="font-medium">{notice.title}</h3>
            <ul className="mt-1 space-y-1">
              {notice.whatWeAsk.map((w) => (
                <li key={w.item}>
                  <span className="font-medium">{w.item}</span>
                  {w.optional && " (optional)"}: {w.why} — because {w.because}.
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-ink/70">{notice.yourRights.join(" · ")}</p>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Who can see my results">
        <ul className="space-y-1 text-sm">
          {grants.map((x) => (
            <li key={x.id} className="flex justify-between gap-2">
              <span>
                {x.recipientRef} ({x.recipientType}): {x.categories.join(", ")} — {x.purpose}.{" "}
                {x.active ? `Until ${x.expiresAt.slice(0, 10)}` : "Ended"}
              </span>
              {x.active && (
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    act(`/sharing/${x.id}/revoke`, { method: "POST" }, "Permission ended.")
                  }
                >
                  Stop
                </button>
              )}
            </li>
          ))}
          {grants.length === 0 && <li className="text-ink/60">You have not shared anything.</li>}
        </ul>
        <form
          className="mt-3 grid gap-2 text-sm sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act("/sharing", { method: "POST", body: JSON.stringify(g) }, "Permission saved.");
          }}
        >
          <label>
            Type
            <select
              className="input w-full"
              value={g.recipientType}
              onChange={(e) => setG({ ...g, recipientType: e.target.value })}
            >
              {["employer", "guardian", "sponsor", "institution", "other"].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            Who (name or email)
            <input
              className="input w-full"
              value={g.recipientRef}
              onChange={(e) => setG({ ...g, recipientRef: e.target.value })}
            />
          </label>
          <label>
            What for
            <input
              className="input w-full"
              value={g.purpose}
              onChange={(e) => setG({ ...g, purpose: e.target.value })}
            />
          </label>
          <label>
            Days (1–365)
            <input
              type="number"
              className="input w-full"
              value={g.days}
              onChange={(e) => setG({ ...g, days: Number(e.target.value) })}
            />
          </label>
          <fieldset className="sm:col-span-2">
            <legend>What they may see</legend>
            {["progress", "grades", "attendance", "contact", "certificates", "fees"].map((c) => (
              <label key={c} className="mr-3">
                <input
                  type="checkbox"
                  checked={g.categories.includes(c)}
                  onChange={() =>
                    setG({
                      ...g,
                      categories: g.categories.includes(c)
                        ? g.categories.filter((x) => x !== c)
                        : [...g.categories, c],
                    })
                  }
                />{" "}
                {c}
              </label>
            ))}
          </fieldset>
          <button className="rounded-sm bg-navy px-3 py-1.5 text-paper sm:col-span-2" type="submit">
            Give permission
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Who else handles my data">
        <ul className="text-sm">
          {procs?.organisations.map((o) => (
            <li key={o.name}>
              <span className="font-medium">{o.name}</span> ({o.country}): {o.whatTheyDo}. Data:{" "}
              {o.dataCategories.join(", ")}.{" "}
              {o.agreementInForce ? "Agreement in force." : "Agreement being renewed."}
            </li>
          ))}
        </ul>
      </PortalSection>
      <PortalSection title="AI features and my chats">
        <ul className="space-y-1 text-sm">
          {ai.map((a) => (
            <li key={a.feature}>
              <span className="font-medium">{a.feature}</span> by {a.provider}. Uses:{" "}
              {a.dataUsed.join(", ")}. Kept {a.keptFor}.{" "}
              {a.canOptOut ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    act(
                      `/ai/${a.feature}/${a.optedOut ? "opt-in" : "opt-out"}`,
                      { method: "POST" },
                      a.optedOut ? "Switched back on." : "Opted out.",
                    )
                  }
                >
                  {a.optedOut ? "Opt back in" : "Opt out"}
                </button>
              ) : (
                "Cannot be switched off."
              )}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="mt-2 rounded-sm border border-navy/30 px-2 py-1 text-xs"
          onClick={async () => {
            if (await confirmAction("Delete all your chats with the assistant?"))
              void act("/chat-history/delete", { method: "POST" }, "Chat history deleted.");
          }}
        >
          Delete my chat history
        </button>
      </PortalSection>
      <PortalSection title="Ask us to delete my data">
        <form
          className="space-y-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              "/deletion",
              { method: "POST", body: JSON.stringify({ scopes, reason }) },
              "Request sent. We reply within 30 days.",
            );
          }}
        >
          {SCOPES.map(([k, l]) => (
            <label key={k} className="block">
              <input
                type="checkbox"
                checked={scopes.includes(k)}
                onChange={() =>
                  setScopes(scopes.includes(k) ? scopes.filter((x) => x !== k) : [...scopes, k])
                }
              />{" "}
              {l}
            </label>
          ))}
          <textarea
            aria-label="Why?"
            className="input w-full"
            rows={2}
            placeholder="Why?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            className="rounded-sm bg-navy px-3 py-1.5 text-paper"
            type="submit"
            disabled={!scopes.length || reason.trim().length < 5}
          >
            Send request
          </button>
        </form>
        <ul className="mt-3 space-y-2 text-sm">
          {dels.map((d) => (
            <li key={d.id} className="rounded-sm bg-white p-2">
              <span className="font-medium">{d.status}</span>
              {d.status === "requested" && (
                <button
                  type="button"
                  className="ml-2 underline"
                  onClick={() =>
                    act(`/deletion/${d.id}/withdraw`, { method: "POST" }, "Withdrawn.")
                  }
                >
                  Withdraw
                </button>
              )}
              <ul className="mt-1 text-xs text-ink/70">
                {d.scopes.map((s) => (
                  <li key={s.scope}>
                    {s.scope}: {s.willBeDeleted ? "will be deleted" : s.note}
                  </li>
                ))}
              </ul>
              {d.decisionNote && <p className="text-xs">Note: {d.decisionNote}</p>}
              {d.result && (
                <p className="text-xs">
                  Done: {d.result.map((r) => `${r.scope} ${r.outcome}`).join("; ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
