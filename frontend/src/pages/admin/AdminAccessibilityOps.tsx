// A42 ACC019-ACC030 — accessibility operations for QA, ICT and senior staff: reported issues and their fixes, the audit report, WCAG conformance runs, assistive-technology coverage, lessons missing captions or transcripts, and who has viewed accommodation records.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, apiFetchBlob, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Issue = {
  id: string;
  page: string;
  category: string;
  severity: string;
  status: string;
  description: string;
  assistiveTech: string | null;
  createdAt: string;
};
type Cov = {
  matrix: {
    tool: string;
    platform: string;
    tests: number;
    passing: number;
    failing: number;
    stale: boolean;
    corePagesNotTested: string[];
  }[];
  untestedCombinations: number;
  failing: number;
};
type Wcag = {
  id: string;
  verdict: string;
  pass: number;
  fail: number;
  manual: number;
  results: { id: string; name: string; result: string; findings: number; note: string }[];
  note?: string;
};
type Gap = {
  lessonId: string;
  lesson: string;
  course: string;
  contentType: string;
  missing: string[];
  inDraft: string[];
};
type Rep = {
  issues: { open: number };
  remediation: { open: number; overdue: number; awaitingVerification: number; verifiedPct: number };
  mediaAlternatives: { lessonsChecked: number; withGaps: number };
  sourceChecks: { check: string; available: boolean; findings: number; high: number }[];
  wcag: { verdict: string } | null;
};
const NEXT: Record<string, string[]> = {
  open: ["triaged", "in_progress", "wont_fix"],
  triaged: ["in_progress", "fixed", "wont_fix"],
  in_progress: ["fixed", "wont_fix"],
  fixed: ["open"],
  wont_fix: ["open"],
};

export default function AdminAccessibilityOps() {
  const userName = useCurrentUserName();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [rep, setRep] = useState<Rep | null>(null);
  const [cov, setCov] = useState<Cov | null>(null);
  const [wcag, setWcag] = useState<Wcag | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const fail = (e: unknown) => setErr((e as Error).message || "Something went wrong.");
  const load = useCallback(() => {
    apiFetch<{ total: number; rows: Issue[] }>(
      `/registry-acc42/issues${status ? `?status=${status}` : ""}`,
    )
      .then((r) => {
        setIssues(r.rows);
        setTotal(r.total);
      })
      .catch(fail);
    apiFetch<Rep>("/registry-acc42/report")
      .then(setRep)
      .catch(() => undefined);
    apiFetch<Cov>("/registry-acc42/at/coverage")
      .then(setCov)
      .catch(() => undefined);
    apiFetch<{ gaps: Gap[] }>("/registry-acc42/media-gaps")
      .then((r) => setGaps(r.gaps))
      .catch(() => undefined);
    apiFetch<Wcag>("/registry-acc42/wcag/latest")
      .then(setWcag)
      .catch(() => undefined);
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);
  async function move(i: Issue, to: string) {
    setErr("");
    setMsg("");
    try {
      await apiFetch(`/registry-acc42/issues/${i.id}/move`, {
        method: "POST",
        body: JSON.stringify({ status: to, note: note[i.id] || undefined }),
      });
      setMsg(`Issue moved to ${to.replace("_", " ")}.`);
      load();
    } catch (e) {
      fail(e);
    }
  }
  async function runWcag() {
    setErr("");
    try {
      setWcag(
        await apiFetch<Wcag>("/registry-acc42/wcag/run", {
          method: "POST",
          body: JSON.stringify({}),
        }),
      );
      setMsg("WCAG run complete.");
    } catch (e) {
      fail(e);
    }
  }
  const dl = async (fmt: string) => {
    try {
      const b = await apiFetchBlob(`/registry-acc42/report?format=${fmt}`);
      openOrDownloadBlob(b.blob, b.filename);
    } catch (e) {
      fail(e);
    }
  };
  return (
    <PortalShell
      role="Admin portal"
      links={[...A18_LINKS, { to: "/admin/accessibility-ops", label: "Accessibility Operations" }]}
      userName={userName}
    >
      <h1 className="font-display text-2xl">Accessibility operations</h1>
      <p role="status" aria-live="polite" className="mt-2 text-sm text-forest">
        {msg}
      </p>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {rep && (
        <PortalSection title="Summary">
          <dl className="grid gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-ink/70">Open issues</dt>
              <dd className="text-xl font-semibold">{rep.issues.open}</dd>
            </div>
            <div>
              <dt className="text-ink/70">Fixes overdue</dt>
              <dd className="text-xl font-semibold">{rep.remediation.overdue}</dd>
            </div>
            <div>
              <dt className="text-ink/70">Awaiting verification</dt>
              <dd className="text-xl font-semibold">{rep.remediation.awaitingVerification}</dd>
            </div>
            <div>
              <dt className="text-ink/70">Lessons missing alternatives</dt>
              <dd className="text-xl font-semibold">
                {rep.mediaAlternatives.withGaps}/{rep.mediaAlternatives.lessonsChecked}
              </dd>
            </div>
          </dl>
          <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
            {rep.sourceChecks.map((s) => (
              <li key={s.check}>
                Source check {s.check}:{" "}
                {s.available
                  ? `${s.findings} finding(s), ${s.high} high`
                  : "source not available here"}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-3 text-sm">
            {["csv", "pdf", "xlsx"].map((f) => (
              <button key={f} type="button" onClick={() => dl(f)} className="underline">
                Download {f.toUpperCase()}
              </button>
            ))}
          </div>
        </PortalSection>
      )}
      <PortalSection title={`Reported issues (${total})`}>
        <label className="text-sm font-medium">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="input ml-2">
            <option value="">All</option>
            {Object.keys(NEXT).map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <ul className="mt-3 divide-y divide-line text-sm">
          {issues.map((i) => (
            <li key={i.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    i.severity === "critical" || i.severity === "high"
                      ? "danger"
                      : i.severity === "medium"
                        ? "warn"
                        : "neutral"
                  }
                >
                  {i.severity}
                </Badge>
                <strong>{i.page}</strong>
                <span className="text-ink/70">
                  {i.category.replace("_", " ")} · {i.status.replace("_", " ")}
                </span>
              </div>
              <p className="mt-1">{i.description}</p>
              {i.assistiveTech && (
                <p className="text-ink/70">Assistive technology: {i.assistiveTech}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`n-${i.id}`}>
                  Resolution note
                </label>
                <input
                  id={`n-${i.id}`}
                  placeholder="Resolution note (needed for fixed / won't fix)"
                  value={note[i.id] ?? ""}
                  onChange={(e) => setNote((o) => ({ ...o, [i.id]: e.target.value }))}
                  className="input w-72"
                />
                {(NEXT[i.status] ?? []).map((to) => (
                  <button
                    key={to}
                    type="button"
                    onClick={() => move(i, to)}
                    className="rounded-full border border-line px-3 py-1 hover:bg-cream"
                  >
                    {to.replace("_", " ")}
                  </button>
                ))}
              </div>
            </li>
          ))}
          {issues.length === 0 && <li className="py-2 text-ink/70">No issues match.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="WCAG 2.1 AA conformance">
        <button type="button" onClick={runWcag} className="btn-primary">
          Run source checks now
        </button>
        {wcag && (
          <>
            <p className="mt-3 text-sm">
              Verdict: <strong>{wcag.verdict}</strong> · {wcag.pass} pass · {wcag.fail} fail ·{" "}
              {wcag.manual} need a person.
            </p>
            <table className="mt-2 w-full text-left text-sm">
              <caption className="sr-only">WCAG success criteria results</caption>
              <thead>
                <tr>
                  <th scope="col" className="py-1">
                    Criterion
                  </th>
                  <th scope="col">Result</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {wcag.results.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="py-1">
                      {r.id} {r.name}
                    </td>
                    <td>{r.result}</td>
                    <td className="text-ink/70">{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </PortalSection>
      {cov && (
        <PortalSection title="Assistive-technology coverage">
          <p className="text-sm">
            {cov.untestedCombinations} combination(s) never tested; {cov.failing} with failures.
          </p>
          <table className="mt-2 w-full text-left text-sm">
            <caption className="sr-only">Assistive technology test matrix</caption>
            <thead>
              <tr>
                <th scope="col" className="py-1">
                  Tool
                </th>
                <th scope="col">Platform</th>
                <th scope="col">Tests</th>
                <th scope="col">Pass</th>
                <th scope="col">Fail</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {cov.matrix.map((m, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="py-1">{m.tool}</td>
                  <td>{m.platform}</td>
                  <td>{m.tests}</td>
                  <td>{m.passing}</td>
                  <td>{m.failing}</td>
                  <td>{m.tests === 0 ? "Never tested" : m.stale ? "Stale" : "Current"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PortalSection>
      )}
      <PortalSection title="Lessons missing captions, transcripts or audio description">
        <ul className="divide-y divide-line text-sm">
          {gaps.slice(0, 50).map((g) => (
            <li key={g.lessonId} className="py-2">
              <strong>{g.lesson}</strong>{" "}
              <span className="text-ink/70">
                ({g.course}, {g.contentType})
              </span>{" "}
              — missing {g.missing.join(", ")}
              {g.inDraft.length > 0 && ` · in draft: ${g.inDraft.join(", ")}`}
            </li>
          ))}
          {gaps.length === 0 && (
            <li className="py-2 text-ink/70">Every published media lesson has its alternatives.</li>
          )}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
