// A37 SIM002/SIM013/SIM016/SIM017/SIM029 — learner's lab page: lab lessons with deadlines and a Launch button, open visits that can be resumed, a problem-report form, and a return handler
// (/lab/return?state=…&status=…) that sends the learner back to the page they started from. Calls /api/registry-sim37.
import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { studentLinks } from "./studentLinks";
type Lab = {
  lessonId: string;
  title: string;
  course: string;
  labCode: string;
  deadline: { state: string; effectiveDue: string; hoursLeft: number; extended: boolean } | null;
};
type Visit = {
  launchId: string;
  labCode: string;
  lessonId: string | null;
  action: "resume" | "restart" | "closed";
  reason: string;
};
const B = "/registry-sim37",
  CATS = ["cannot_open", "stuck", "lost_work", "wrong_result", "slow", "other"];
const dueText = (d: Lab["deadline"]) =>
  !d
    ? "No deadline"
    : d.state === "closed"
      ? "Closed"
      : d.state === "not_open"
        ? "Not open yet"
        : d.state === "late"
          ? "Late — still accepted"
          : `Due ${new Date(d.effectiveDue).toLocaleString()} (${d.hoursLeft > 0 ? `${Math.round(d.hoursLeft)} h left` : "past"})${d.extended ? " · extended" : ""}`;
export default function StudentLabs() {
  const userName = useCurrentUserName();
  const [labs, setLabs] = useState<Lab[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rep, setRep] = useState({ launchId: "", category: CATS[0], description: "" });
  const [sent, setSent] = useState<string | null>(null);
  const load = () => {
    apiFetch<Lab[]>(`${B}/my-labs`)
      .then(setLabs)
      .catch(() => setErr("Could not load your labs."));
    apiFetch<Visit[]>(`${B}/open-visits`)
      .then(setVisits)
      .catch(() => undefined);
  };
  useEffect(() => {
    const q = new URLSearchParams(window.location.search),
      state = q.get("state"); // return from the lab
    if (window.location.pathname === "/lab/return" && state) {
      apiFetch<{ path: string; banner: string }>(`${B}/return`, {
        method: "POST",
        body: JSON.stringify({ state, status: q.get("status") ?? "exited" }),
      })
        .then((r) => {
          sessionStorage.setItem("lab-banner", r.banner);
          window.location.replace(r.path.startsWith("/lab/") ? "/student/labs" : r.path);
        })
        .catch(() => window.location.replace("/student/labs"));
      return;
    }
    setMsg(sessionStorage.getItem("lab-banner"));
    sessionStorage.removeItem("lab-banner");
    load();
  }, []);
  async function go(lessonId: string) {
    setErr(null);
    try {
      const r = await apiFetch<{ launchId: string; url: string; assertion: string }>(
        `${B}/lessons/${lessonId}/launch`,
        { method: "POST", body: JSON.stringify({ returnPath: "/student/labs" }) },
      );
      await apiFetch(`${B}/launches/${r.launchId}/opened`, { method: "POST" });
      window.location.href = `${r.url}&assertion=${encodeURIComponent(r.assertion)}`;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not open the lab.");
    }
  }
  async function resume(v: Visit) {
    setErr(null);
    try {
      const r = await apiFetch<{
        action: string;
        url?: string;
        assertion?: string;
        reason: string;
      }>(`${B}/launches/${v.launchId}/recover`, { method: "POST" });
      if (r.action === "resume" && r.url)
        window.location.href = `${r.url}&assertion=${encodeURIComponent(r.assertion ?? "")}`;
      else {
        setMsg(r.reason);
        load();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not resume.");
    }
  }
  async function report(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const r = await apiFetch<{ message: string }>(`${B}/failures`, {
        method: "POST",
        body: JSON.stringify({ ...rep, launchId: rep.launchId || undefined }),
      });
      setSent(r.message);
      setRep({ ...rep, description: "" });
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Could not send the report.");
    }
  }
  if (window.location.pathname === "/lab/return")
    return (
      <PortalShell role="Student portal" links={studentLinks} userName={userName}>
        <p role="status">Taking you back…</p>
      </PortalShell>
    );
  return (
    <PortalShell role="Student portal" links={studentLinks} userName={userName}>
      <h1 className="font-display text-2xl">Virtual labs</h1>
      {msg && (
        <p role="status" className="mt-3 text-sm">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="mt-3 text-sm text-navy-dark">
          {err}
        </p>
      )}
      <PortalSection title="Lab tasks">
        <ul className="space-y-2 text-sm">
          {labs.map((l) => (
            <li
              key={l.lessonId}
              className="flex flex-wrap items-center justify-between gap-2 border border-line p-3"
            >
              <span>
                <strong>{l.title}</strong> · {l.course} · {l.labCode}
                <br />
                <span className="text-ink/60">{dueText(l.deadline)}</span>
              </span>
              <button
                type="button"
                className="btn-primary disabled:opacity-50"
                disabled={l.deadline?.state === "closed" || l.deadline?.state === "not_open"}
                onClick={() => go(l.lessonId)}
              >
                Open lab
              </button>
            </li>
          ))}
          {!labs.length && <li className="text-ink/60">No lab tasks yet.</li>}
        </ul>
      </PortalSection>
      {visits.length > 0 && (
        <PortalSection title="Pick up where you stopped">
          <ul className="space-y-2 text-sm">
            {visits.map((v) => (
              <li key={v.launchId} className="border border-line p-3">
                {v.labCode} · {v.reason}{" "}
                {v.action === "resume" ? (
                  <button type="button" className="ml-2 underline" onClick={() => resume(v)}>
                    Resume
                  </button>
                ) : (
                  <button type="button" className="ml-2 underline" onClick={() => resume(v)}>
                    Find out how to continue
                  </button>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      )}
      <PortalSection title="Something went wrong in the lab?">
        {sent ? (
          <p role="status" className="text-sm">
            {sent}
          </p>
        ) : (
          <form onSubmit={report} className="grid gap-2 text-sm sm:grid-cols-2">
            <label>
              What happened
              <select
                className="input mt-1"
                value={rep.category}
                onChange={(e) => setRep({ ...rep, category: e.target.value })}
              >
                {CATS.map((c) => (
                  <option key={c} value={c}>
                    {c.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Which visit (optional)
              <select
                className="input mt-1"
                value={rep.launchId}
                onChange={(e) => setRep({ ...rep, launchId: e.target.value })}
              >
                <option value="">Not sure</option>
                {visits.map((v) => (
                  <option key={v.launchId} value={v.launchId}>
                    {v.labCode}
                  </option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              Describe it
              <textarea
                required
                minLength={15}
                className="input mt-1"
                value={rep.description}
                onChange={(e) => setRep({ ...rep, description: e.target.value })}
              />
            </label>
            <button className="btn-primary sm:col-span-2">Send report</button>
          </form>
        )}
      </PortalSection>
    </PortalShell>
  );
}
