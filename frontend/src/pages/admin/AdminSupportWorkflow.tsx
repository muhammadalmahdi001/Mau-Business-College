// A31 SUP014/027/033 — support workload, response targets, availability notices, and referrals waiting for me.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

type Load = {
  totalOpen: number;
  unassigned: number;
  list: {
    assigneeId: string | null;
    name: string;
    open: number;
    escalated: number;
    overdue: number;
    oldestDays: number;
  }[];
};
type Sla = { priority: string; hours: number; isDefault: boolean }[];
type Notice = {
  id: string;
  title: string;
  body: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
  retractedAt: string | null;
};
type Ref = { id: string; type: string; subject: string; note: string; status: string };
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/support-workflow", label: "Support workflow" },
];

export default function AdminSupportWorkflow() {
  const userName = useCurrentUserName();
  const [load, setLoad] = useState<Load | null>(null);
  const [sla, setSla] = useState<Sla>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Notice[]>([]);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [n, setN] = useState({ title: "", body: "", startsAt: "", endsAt: "" });
  const [outcome, setOutcome] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const [w, s, no] = await Promise.all([
        apiFetch<Load>("/support-workflow/workload"),
        apiFetch<Sla>("/support-workflow/sla"),
        apiFetch<Notice[]>("/support-workflow/notices?all=1"),
      ]);
      setLoad(w);
      setSla(s);
      setNotices(no);
      setErr(null);
      setRefs(await apiFetch<Ref[]>("/support-workflow/referrals/mine").catch(() => []));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Support workflow</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection
        title={`Workload — ${load?.totalOpen ?? 0} open, ${load?.unassigned ?? 0} unassigned`}
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th>Person</th>
              <th>Open</th>
              <th>Escalated</th>
              <th>Overdue</th>
              <th>Oldest (days)</th>
            </tr>
          </thead>
          <tbody>
            {load?.list.map((r) => (
              <tr key={r.assigneeId ?? "none"}>
                <td>{r.name}</td>
                <td>{r.open}</td>
                <td>{r.escalated}</td>
                <td>{r.overdue > 0 ? <Badge tone="danger">{r.overdue}</Badge> : 0}</td>
                <td>{r.oldestDays}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PortalSection>
      <PortalSection title="First-response targets (hours)">
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            const body = Object.fromEntries(
              Object.entries(draft)
                .filter(([, v]) => v !== "")
                .map(([k, v]) => [k, Number(v)]),
            );
            void act(() =>
              apiFetch("/support-workflow/sla", { method: "PUT", body: JSON.stringify(body) }).then(
                () => setDraft({}),
              ),
            );
          }}
        >
          {sla.map((s) => (
            <label key={s.priority}>
              {s.priority}
              {s.isDefault ? " (default)" : ""}
              <input
                type="number"
                min={1}
                max={720}
                className="input w-24"
                placeholder={String(s.hours)}
                value={draft[s.priority] ?? ""}
                onChange={(e) => setDraft({ ...draft, [s.priority]: e.target.value })}
              />
            </label>
          ))}
          <button className="btn-primary">Save targets</button>
        </form>
      </PortalSection>
      <PortalSection title="Referrals waiting for me">
        <ul className="text-sm">
          {refs.map((r) => (
            <li key={r.id} className="border-b border-line py-1">
              {r.type}: {r.subject} — {r.note} <Badge tone="warn">{r.status}</Badge>
              <input
                className="input ml-2 w-48"
                aria-label="Outcome note"
                placeholder="Outcome note"
                value={outcome[r.id] ?? ""}
                onChange={(e) => setOutcome({ ...outcome, [r.id]: e.target.value })}
              />
              {r.status === "open" && (
                <>
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        apiFetch(`/support-workflow/referrals/${r.id}/decide`, {
                          method: "POST",
                          body: JSON.stringify({ status: "accepted" }),
                        }),
                      )
                    }
                  >
                    Accept
                  </button>
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        apiFetch(`/support-workflow/referrals/${r.id}/decide`, {
                          method: "POST",
                          body: JSON.stringify({
                            status: "declined",
                            outcomeNote: outcome[r.id] ?? "",
                          }),
                        }),
                      )
                    }
                  >
                    Decline
                  </button>
                </>
              )}
              {r.status === "accepted" && (
                <button
                  className="ml-2 underline"
                  onClick={() =>
                    void act(() =>
                      apiFetch(`/support-workflow/referrals/${r.id}/decide`, {
                        method: "POST",
                        body: JSON.stringify({
                          status: "completed",
                          outcomeNote: outcome[r.id] ?? "",
                        }),
                      }),
                    )
                  }
                >
                  Complete
                </button>
              )}
            </li>
          ))}
          {refs.length === 0 && <li className="text-ink/50">None.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Availability notices (shown to students on the Support page)">
        <form
          className="grid gap-2 text-sm sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() =>
              apiFetch("/support-workflow/notices", {
                method: "POST",
                body: JSON.stringify({
                  ...n,
                  startsAt: new Date(n.startsAt).toISOString(),
                  endsAt: new Date(n.endsAt).toISOString(),
                }),
              }).then(() => setN({ title: "", body: "", startsAt: "", endsAt: "" })),
            );
          }}
        >
          <label>
            Title
            <input
              className="input"
              value={n.title}
              onChange={(e) => setN({ ...n, title: e.target.value })}
              required
            />
          </label>
          <label>
            Message
            <input
              className="input"
              value={n.body}
              onChange={(e) => setN({ ...n, body: e.target.value })}
              required
            />
          </label>
          <label>
            From
            <input
              type="datetime-local"
              className="input"
              value={n.startsAt}
              onChange={(e) => setN({ ...n, startsAt: e.target.value })}
              required
            />
          </label>
          <label>
            Until
            <input
              type="datetime-local"
              className="input"
              value={n.endsAt}
              onChange={(e) => setN({ ...n, endsAt: e.target.value })}
              required
            />
          </label>
          <button className="btn-primary sm:col-span-2">Publish notice</button>
        </form>
        <ul className="mt-2 text-sm">
          {notices.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              <strong>{x.title}</strong>{" "}
              {x.active ? (
                <Badge tone="ok">showing</Badge>
              ) : (
                <Badge tone="neutral">{x.retractedAt ? "retracted" : "not showing"}</Badge>
              )}{" "}
              · {new Date(x.startsAt).toLocaleString()} – {new Date(x.endsAt).toLocaleString()}
              {!x.retractedAt && (
                <button
                  className="ml-2 underline"
                  onClick={() =>
                    void act(() =>
                      apiFetch(`/support-workflow/notices/${x.id}/retract`, { method: "POST" }),
                    )
                  }
                >
                  Retract
                </button>
              )}
            </li>
          ))}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
