// A32 CER001,005,006,014,016,019-023,025 — certificate operations console.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { getToken } from "../../lib/token-store";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/certificate-ops", label: "Certificate operations" },
];
type Tpl = {
  id: string;
  name: string;
  bodyText: string;
  isDefault: boolean;
  signatoryName: string | null;
};
type Req = {
  id: string;
  courseId: string;
  studentId: string;
  grade: string | null;
  status: string;
};
type Rule = {
  requireCompletion: boolean;
  minGradePercent: number | null;
  minAttendancePercent: number | null;
  blockOnHold: boolean;
};
type Policy = {
  autoIssue: boolean;
  directIssuerRoles: string[];
  requireApprovalForOthers: boolean;
};
type Elig = { eligible: boolean; reasons: string[] };
type Ev = {
  id: string;
  label: string;
  actorEmail: string;
  detail: string | null;
  createdAt: string;
};
type Crit = {
  id: string;
  badgeId: string;
  kind: string;
  threshold: number | null;
  courseId: string | null;
};
const send = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/certificate-ops${path}`, { method, body: JSON.stringify(body) });
const ask = (q: string) => window.prompt(q) ?? "";

export default function AdminCertificateOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [crit, setCrit] = useState<Crit[]>([]);
  const [rule, setRule] = useState<Rule | null>(null);
  const [elig, setElig] = useState<Elig | null>(null);
  const [trail, setTrail] = useState<Ev[]>([]);
  const [f, setF] = useState({
    name: "",
    body: "This certifies that {{student}} ({{studentNumber}}) has successfully completed {{course}} with a result of {{grade}} on {{date}}. Verification code: {{code}}.",
    signatory: "",
    courseId: "",
    studentId: "",
    minGrade: "",
    minAtt: "",
    certId: "",
    badgeId: "",
    kind: "course_completion",
    threshold: "",
    evType: "assessment",
    evRef: "",
    from: "",
    to: "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const load = useCallback(async () => {
    try {
      const [t, r, p, c] = await Promise.all([
        apiFetch<Tpl[]>("/certificate-ops/templates"),
        apiFetch<Req[]>("/certificate-ops/issue-requests?status=pending"),
        apiFetch<Policy>("/certificate-ops/policy"),
        apiFetch<Crit[]>("/certificate-ops/badge-criteria").catch(() => [] as Crit[]),
      ]);
      setTpls(t);
      setReqs(r);
      setPolicy(p);
      setCrit(c);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  const fetchFile = (path: string, name: string) =>
    act(async () => {
      const res = await fetch(`/api/certificate-ops${path}`, {
        credentials: "include",
        headers: { Authorization: `Bearer ${getToken() ?? ""}` },
      });
      if (!res.ok)
        throw new Error((await res.json().catch(() => ({ message: "Download failed." }))).message);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    });
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Certificate operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Templates (placeholders: student, studentNumber, course, grade, date, code, institution, signatory)">
        <div className="grid gap-2 text-sm">
          <input
            aria-label="Template name"
            className="input"
            placeholder="Template name"
            value={f.name}
            onChange={set("name")}
          />
          <textarea
            className="input h-20"
            value={f.body}
            onChange={set("body")}
            aria-label="Certificate wording"
          />
          <input
            aria-label="Signatory name"
            className="input"
            placeholder="Signatory name"
            value={f.signatory}
            onChange={set("signatory")}
          />
        </div>
        <button
          className="btn-primary mt-2 text-sm"
          onClick={() =>
            void act(() =>
              send("/templates", {
                name: f.name,
                bodyText: f.body,
                signatoryName: f.signatory || null,
              }),
            )
          }
        >
          Save template
        </button>
        <ul className="mt-2 text-sm">
          {tpls.map((t) => (
            <li key={t.id} className="border-b border-line py-1">
              {t.name} {t.isDefault && <Badge tone="ok">default</Badge>}
              {!t.isDefault && (
                <button
                  className="ml-2 underline"
                  onClick={() => void act(() => send(`/templates/${t.id}/default`, {}))}
                >
                  Make default
                </button>
              )}
              {!t.isDefault && (
                <button
                  className="ml-2 underline"
                  onClick={() => void act(() => send(`/templates/${t.id}`, {}, "DELETE"))}
                >
                  Archive
                </button>
              )}
            </li>
          ))}
          {tpls.length === 0 && (
            <li className="text-ink/50">No templates yet; built-in wording is used.</li>
          )}
        </ul>
      </PortalSection>
      <PortalSection title="Eligibility for one course and student">
        <div className="grid gap-2 sm:grid-cols-4 text-sm">
          <input
            aria-label="Course ID"
            className="input"
            placeholder="Course ID"
            value={f.courseId}
            onChange={set("courseId")}
          />
          <input
            aria-label="Student ID"
            className="input"
            placeholder="Student ID"
            value={f.studentId}
            onChange={set("studentId")}
          />
          <input
            aria-label="Min grade %"
            className="input"
            placeholder="Min grade %"
            value={f.minGrade}
            onChange={set("minGrade")}
          />
          <input
            aria-label="Min attendance %"
            className="input"
            placeholder="Min attendance %"
            value={f.minAtt}
            onChange={set("minAtt")}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          <button
            className="underline"
            disabled={!f.courseId}
            onClick={() =>
              void act(async () =>
                setRule(await apiFetch<Rule>(`/certificate-ops/rules/${f.courseId}`)),
              )
            }
          >
            Show rule
          </button>
          <button
            className="underline"
            disabled={!f.courseId}
            onClick={() =>
              void act(() =>
                send(
                  `/rules/${f.courseId}`,
                  {
                    minGradePercent: f.minGrade ? Number(f.minGrade) : null,
                    minAttendancePercent: f.minAtt ? Number(f.minAtt) : null,
                  },
                  "PUT",
                ),
              )
            }
          >
            Save minimums
          </button>
          <button
            className="underline"
            disabled={!f.courseId}
            onClick={() =>
              void act(() =>
                send(
                  `/rules/${f.courseId}`,
                  { requireCompletion: !(rule?.requireCompletion ?? false) },
                  "PUT",
                ),
              )
            }
          >
            Toggle “must be completed”
          </button>
          <button
            className="underline"
            disabled={!f.courseId || !f.studentId}
            onClick={() =>
              void act(async () =>
                setElig(
                  await apiFetch<Elig>(`/certificate-ops/eligibility/${f.courseId}/${f.studentId}`),
                ),
              )
            }
          >
            Check student
          </button>
          <button
            className="underline"
            disabled={!f.courseId}
            onClick={() =>
              void act(async () =>
                setTrail(await apiFetch<Ev[]>(`/certificate-ops/trail?courseId=${f.courseId}`)),
              )
            }
          >
            Audit trail
          </button>
        </div>
        {rule && (
          <p className="mt-2 text-sm">
            Completion required: {String(rule.requireCompletion)} · min grade{" "}
            {rule.minGradePercent ?? "—"}% · min attendance {rule.minAttendancePercent ?? "—"}%
          </p>
        )}
        {elig && (
          <p className="mt-2 text-sm">
            <Badge tone={elig.eligible ? "ok" : "danger"}>
              {elig.eligible ? "eligible" : "not eligible"}
            </Badge>{" "}
            {elig.reasons.join(" ")}
          </p>
        )}
        {trail.length > 0 && (
          <ul className="mt-2 text-sm">
            {trail.map((t) => (
              <li key={t.id} className="border-b border-line py-1">
                {new Date(t.createdAt).toLocaleString()} · {t.label} · {t.actorEmail}
                {t.detail ? ` · ${t.detail}` : ""}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      <PortalSection title="Issue requests waiting for approval">
        <ul className="text-sm">
          {reqs.map((r) => (
            <li key={r.id} className="border-b border-line py-1">
              Course {r.courseId} · student {r.studentId} · grade {r.grade ?? "—"}
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() => send(`/issue-requests/${r.id}/decide`, { approve: true }))
                }
              >
                Approve and issue
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() =>
                      send(`/issue-requests/${r.id}/decide`, { approve: false, note: n }),
                    );
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {reqs.length === 0 && <li className="text-ink/50">Nothing waiting.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Download and export">
        <div className="flex flex-wrap gap-2 text-sm">
          <input
            aria-label="Certificate ID"
            className="input"
            placeholder="Certificate ID"
            value={f.certId}
            onChange={set("certId")}
          />
          <button
            className="underline"
            disabled={!f.certId}
            onClick={() => void fetchFile(`/download/${f.certId}?format=html`, "certificate.html")}
          >
            Download page
          </button>
          <button
            className="underline"
            disabled={!f.certId}
            onClick={() => void fetchFile(`/download/${f.certId}?format=txt`, "certificate.txt")}
          >
            Download plain text
          </button>
          <button
            className="underline"
            onClick={() =>
              void fetchFile(
                `/export.csv${f.courseId ? `?courseId=${f.courseId}` : ""}`,
                "certificates.csv",
              )
            }
          >
            Export CSV{f.courseId ? " (this course)" : ""}
          </button>
        </div>
      </PortalSection>
      <PortalSection title="Badge criteria and evidence">
        <div className="grid gap-2 sm:grid-cols-4 text-sm">
          <input
            aria-label="Badge ID"
            className="input"
            placeholder="Badge ID"
            value={f.badgeId}
            onChange={set("badgeId")}
          />
          <select aria-label="Kind" className="input" value={f.kind} onChange={set("kind")}>
            {["course_completion", "grade_at_least", "attendance_at_least", "manual"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <input
            aria-label="Threshold %"
            className="input"
            placeholder="Threshold %"
            value={f.threshold}
            onChange={set("threshold")}
          />
          <button
            className="btn-primary"
            disabled={!f.badgeId}
            onClick={() =>
              void act(() =>
                send(
                  `/badge-criteria/${f.badgeId}`,
                  {
                    kind: f.kind,
                    threshold: f.threshold ? Number(f.threshold) : null,
                    courseId: f.kind === "manual" ? null : f.courseId,
                  },
                  "PUT",
                ),
              )
            }
          >
            Set criteria (uses Course ID above)
          </button>
        </div>
        <ul className="mt-2 text-sm">
          {crit.map((c) => (
            <li key={c.id} className="border-b border-line py-1">
              {c.badgeId} · {c.kind}
              {c.threshold ? ` ≥ ${c.threshold}%` : ""} · {c.courseId ?? "manual"}{" "}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/badge-criteria/${c.badgeId}`, {}, "DELETE"))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 grid gap-2 sm:grid-cols-4 text-sm">
          <select aria-label="Ev type" className="input" value={f.evType} onChange={set("evType")}>
            {[
              "certificate",
              "assessment",
              "attendance",
              "portfolio",
              "instructor_observation",
              "external",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <input
            aria-label="Evidence reference"
            className="input sm:col-span-2"
            placeholder="Evidence reference"
            value={f.evRef}
            onChange={set("evRef")}
          />
          <button
            className="btn-primary"
            disabled={!f.badgeId || !f.studentId}
            onClick={() =>
              void act(() =>
                send("/badge-evidence", {
                  studentId: f.studentId,
                  badgeId: f.badgeId,
                  evidenceType: f.evType,
                  reference: f.evRef,
                }),
              )
            }
          >
            Attach evidence (uses Student ID above)
          </button>
        </div>
      </PortalSection>
      {policy && (
        <PortalSection title="Issuance policy">
          <div className="grid gap-1 text-sm">
            <label>
              <input
                type="checkbox"
                checked={policy.autoIssue}
                onChange={(e) =>
                  void act(() => send("/policy", { ...policy, autoIssue: e.target.checked }, "PUT"))
                }
              />{" "}
              issue automatically when a student completes an eligible course
            </label>
            <label>
              <input
                type="checkbox"
                checked={policy.requireApprovalForOthers}
                onChange={(e) =>
                  void act(() =>
                    send(
                      "/policy",
                      { ...policy, requireApprovalForOthers: e.target.checked },
                      "PUT",
                    ),
                  )
                }
              />{" "}
              trainers must request approval (only {policy.directIssuerRoles.join(", ")} issue
              directly)
            </label>
          </div>
        </PortalSection>
      )}
    </PortalShell>
  );
}
