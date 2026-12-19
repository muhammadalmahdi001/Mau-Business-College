// A65 INT — Proctoring: the privacy policy for an exam, the notice learners must accept, who accepted, the sessions that ran, results and who looked at them; and the learner side (read, accept or withdraw, start).
// Real routes (under /registry-int46): GET|PUT /proctoring-policy/:id, POST /proctoring-notice/:id/publish, GET /proctoring-notice/:id, POST /proctoring-notice/:id/accept, POST /proctoring-notice/:id/withdraw,
// GET /proctoring-notice/:id/report, GET /proctoring-sessions/:id, GET /proctoring-results/:id, GET /proctoring-results/:id/viewing-log, POST /proctoring-launch/:id, POST /proctoring-admit/:id.
// :id is an assessment id (a session id for results and the viewing log); the assessment is chosen from a list, the session from the sessions list.
import { useState } from "react";
import { apiFetch } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel } from "../ui59";
import { FormCard, TickGroup } from "../ui60";
import { Choose1, useAssessmentOptions } from "../ui61";
import { Section } from "../ui62";
import { useDirectory } from "../ui58";
import { I } from "./intRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const nice = (s: string) => {
  const t = s.replace(/[_-]/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const VIEWERS = ["SUPER_ADMIN", "EXAMINATION_OFFICER", "AUDITOR", "QA_OFFICER", "REGISTRAR"].map(
  (r) => ({ id: r, label: nice(r) }),
);
const BROWSERS = [
  { id: "chrome", label: "Chrome" },
  { id: "edge", label: "Edge" },
  { id: "firefox", label: "Firefox" },
  { id: "safari", label: "Safari" },
];

function AssessmentPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const a = useAssessmentOptions();
  return (
    <Choose1
      label="Assessment"
      value={value}
      onChange={onChange}
      options={a.options}
      none="Choose an assessment…"
      wide
    />
  );
}

export function ProctorPolicyPanel() {
  const [asm, setAsm] = useState("");
  const [n, setN] = useState(0);
  const pol = useGet<Rec>(asm ? I.getProctoringPolicy(asm) : null, [asm, n]);
  const act = useAction(() => {
    setN((x) => x + 1);
    setD(null);
  });
  const [d, setD] = useState<Rec | null>(null);
  const p = d ?? pol.data ?? {};
  const set = (k: string, v: unknown) => setD({ ...(d ?? pol.data ?? {}), [k]: v });
  const required = bool(p.required);
  const anyCapture = ["captureVideo", "captureAudio", "captureScreen", "captureKeystrokes"].some(
    (k) => bool(p[k]),
  );
  const days = num(p.retentionDays);
  const problem =
    required && days < 1
      ? "Say how many days recordings are kept (at least 1)."
      : days > 365
        ? "Recordings cannot be kept more than 365 days."
        : asArr<string>(p.allowedBrowsers).length === 0 && required
          ? "Allow at least one browser."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Choose only what you need. Every kind of recording is a privacy cost to the learner and
        learners are told exactly what is recorded.
      </Banner>
      <Status act={act} />
      <AssessmentPick
        value={asm}
        onChange={(v) => {
          setAsm(v);
          setD(null);
        }}
      />
      {asm && (
        <Loaded q={pol}>
          {() => (
            <FormCard
              title="Proctoring policy"
              submit="Save the policy"
              busy={act.busy}
              disabled={!!problem || d === null}
              onSubmit={() =>
                act.run(
                  I.putProctoringPolicy(asm),
                  "PUT",
                  {
                    required,
                    captureVideo: bool(p.captureVideo),
                    captureAudio: bool(p.captureAudio),
                    captureScreen: bool(p.captureScreen),
                    captureKeystrokes: bool(p.captureKeystrokes),
                    retentionDays: days || undefined,
                    viewerRoles: asArr<string>(p.viewerRoles),
                    allowedBrowsers: asArr<string>(p.allowedBrowsers),
                  },
                  "Policy saved. Publish the notice so learners can accept it.",
                )
              }
            >
              {(problem || d === null) && (
                <p className="text-xs text-ink/60">
                  Saving is off because: {problem || "nothing has been changed."}
                </p>
              )}
              <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={required}
                  onChange={(e) => set("required", e.target.checked)}
                />{" "}
                This exam is proctored
              </label>
              {required && (
                <>
                  <TickGroup
                    legend="What is recorded"
                    value={[
                      "captureVideo",
                      "captureAudio",
                      "captureScreen",
                      "captureKeystrokes",
                    ].filter((k) => bool(p[k]))}
                    onChange={(v) =>
                      setD({
                        ...(d ?? pol.data ?? {}),
                        captureVideo: v.includes("captureVideo"),
                        captureAudio: v.includes("captureAudio"),
                        captureScreen: v.includes("captureScreen"),
                        captureKeystrokes: v.includes("captureKeystrokes"),
                      })
                    }
                    options={[
                      { id: "captureVideo", label: "Camera video" },
                      { id: "captureAudio", label: "Microphone audio" },
                      { id: "captureScreen", label: "The screen" },
                      { id: "captureKeystrokes", label: "Keystroke timing" },
                    ]}
                    hint={
                      anyCapture ? undefined : "Nothing is recorded; only the browser is checked."
                    }
                  />
                  <Field
                    label="Keep recordings for (days)"
                    type="number"
                    value={String(days || "")}
                    onChange={(v) => set("retentionDays", Number(v))}
                  />
                  <TickGroup
                    legend="Who may see recordings"
                    value={asArr<string>(p.viewerRoles)}
                    onChange={(v) => set("viewerRoles", v)}
                    options={VIEWERS}
                  />
                  <TickGroup
                    legend="Browsers allowed"
                    value={asArr<string>(p.allowedBrowsers)}
                    onChange={(v) => set("allowedBrowsers", v)}
                    options={BROWSERS}
                  />
                </>
              )}
            </FormCard>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function ProctorNoticePanel() {
  const [asm, setAsm] = useState("");
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const rep = useGet<Rec>(asm ? I.getProctoringNoticeReport(asm) : null, [asm, n]);
  const notice = useGet<Rec>(asm ? I.getProctoringNotice(asm) : null, [asm, n]);
  const dir = useDirectory();
  const name = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "Learner";
  const accepted = rowsOf(rep.data, "accepted", "consents", "rows");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <AssessmentPick value={asm} onChange={setAsm} />
      {asm && (
        <>
          <Section title="The notice learners see">
            <Loaded q={notice}>
              {(d) =>
                !d.notice ? (
                  <Empty>No notice is published. Save the policy, then publish.</Empty>
                ) : (
                  <div className="rounded border border-line bg-white p-3 text-sm">
                    <p className="text-xs text-ink/65">Version {num(rec(d.notice).version)}</p>
                    <p className="whitespace-pre-wrap">
                      {str(rec(d.notice).text ?? rec(d.notice).body)}
                    </p>
                  </div>
                )
              }
            </Loaded>
            <TwoStep
              label="Publish the notice from the current policy"
              sure="Yes, publish a new version"
              onYes={() =>
                void act.run(
                  I.postProctoringNoticePublish(asm),
                  "POST",
                  undefined,
                  "Notice published. Learners must accept the new version.",
                )
              }
            />
          </Section>
          <Section title="Who has accepted">
            <Loaded q={rep}>
              {(r) => (
                <div className="space-y-2 text-sm">
                  <p>
                    {num(r.accepted ?? accepted.length)} accepted
                    {r.pending != null ? `, ${num(r.pending)} not yet` : ""}
                    {r.withdrawn != null ? `, ${num(r.withdrawn)} withdrew` : ""}.
                  </p>
                  {accepted.length > 0 && (
                    <ul className="space-y-1 text-xs">
                      {accepted.map((c, i) => (
                        <li key={i} className="rounded border border-line bg-white p-2">
                          {name(str(c.userId))} · version {num(c.version)} ·{" "}
                          {stamp(str(c.acceptedAt))}
                          {str(c.withdrawnAt) ? ` · withdrew ${stamp(str(c.withdrawnAt))}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function ProctorSessionsPanel() {
  const [asm, setAsm] = useState("");
  const sessions = useGet<unknown>(asm ? I.getProctoringSessions(asm) : null, [asm]);
  const [open, setOpen] = useState("");
  const result = useGet<Rec>(open ? I.getProctoringResults(open) : null, [open]);
  const log = useGet<unknown>(open ? I.getProctoringResultsViewingLog(open) : null, [open]);
  const dir = useDirectory();
  const name = (id: string) => dir.people.find((p) => p.id === id)?.email ?? "Learner";
  const rows = rowsOf(sessions.data, "sessions", "items");
  const views = rowsOf(log.data, "items", "log");
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Opening a result is recorded, whether or not you are allowed to see it.
      </Banner>
      <AssessmentPick
        value={asm}
        onChange={(v) => {
          setAsm(v);
          setOpen("");
        }}
      />
      {asm && (
        <Loaded q={sessions}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nobody has started a proctored session.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((s) => (
                  <li key={str(s.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{name(str(s.userId))}</span>
                      <StatusPill status={str(s.status)} />
                    </div>
                    <p className="text-xs text-ink/65">
                      {str(s.browserName)} · started {stamp(str(s.launchedAt))}
                      {str(s.resultAt) ? ` · result ${stamp(str(s.resultAt))}` : ""}
                    </p>
                    {str(s.resultAt) && (
                      <Go quiet onClick={() => setOpen(open === str(s.id) ? "" : str(s.id))}>
                        {open === str(s.id) ? "Close the result" : "Open the result"}
                      </Go>
                    )}
                    {open === str(s.id) && (
                      <div className="mt-2 space-y-2">
                        <Loaded q={result}>
                          {(r) => (
                            <div className="rounded bg-paper p-2 text-xs">
                              <p>Status: {nice(str(r.status))}</p>
                              {typeof r.result === "object" && r.result ? (
                                Object.entries(rec(r.result))
                                  .filter(([, v]) => typeof v !== "object")
                                  .map(([k, v]) => (
                                    <p key={k}>
                                      {nice(k)}: {String(v)}
                                    </p>
                                  ))
                              ) : (
                                <p>{str(r.result)}</p>
                              )}
                            </div>
                          )}
                        </Loaded>
                        <p className="text-xs font-medium">Who has opened this result</p>
                        <Loaded q={log}>
                          {() =>
                            views.length === 0 ? (
                              <p className="text-xs">Nobody yet.</p>
                            ) : (
                              <ul className="text-xs">
                                {views.map((v, i) => (
                                  <li key={i}>
                                    {name(str(v.userId))} · {stamp(str(v.createdAt))} ·{" "}
                                    {bool(v.allowed) ? "allowed" : "refused"}
                                  </li>
                                ))}
                              </ul>
                            )
                          }
                        </Loaded>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function LearnerProctorPanel() {
  const [asm, setAsm] = useState("");
  const [n, setN] = useState(0);
  const notice = useGet<Rec>(asm ? I.getProctoringNotice(asm) : null, [asm, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [read, setRead] = useState(false);
  const [launch, setLaunch] = useState<Rec | null>(null);
  const [lerr, setLerr] = useState("");
  const [check, setCheck] = useState("");
  const nt = rec(notice.data?.notice);
  async function start() {
    setLerr("");
    setLaunch(null);
    try {
      setLaunch(
        await apiFetch<Rec>(I.postProctoringLaunch(asm), {
          method: "POST",
          body: JSON.stringify({}),
        }),
      );
    } catch (e) {
      setLerr((e as Error).message || "The exam browser could not be started.");
    }
  }
  async function browserCheck() {
    setCheck("");
    try {
      await apiFetch(I.postProctoringAdmit(asm), {
        method: "POST",
        body: JSON.stringify({
          userAgent: navigator.userAgent.slice(0, 500),
          url: window.location.href.slice(0, 1000),
        }),
      });
      setCheck("This browser is accepted for the exam.");
    } catch (e) {
      setCheck((e as Error).message || "This browser is not accepted.");
    }
  }
  return (
    <div className="space-y-4">
      <Status act={act} />
      <AssessmentPick
        value={asm}
        onChange={(v) => {
          setAsm(v);
          setRead(false);
          setLaunch(null);
        }}
      />
      {asm && (
        <Loaded q={notice}>
          {() =>
            !bool(notice.data?.required) && !notice.data?.notice ? (
              <Empty>This exam is not proctored.</Empty>
            ) : (
              <div className="space-y-3">
                <Panel title="What will be recorded" note={`Version ${num(nt.version)}`}>
                  <p className="whitespace-pre-wrap text-sm">{str(nt.text ?? nt.body)}</p>
                </Panel>
                {bool(notice.data?.accepted) ? (
                  <>
                    <StatusPill status="accepted" />
                    <TwoStep
                      label="Withdraw my consent"
                      sure="Yes, withdraw (I will need another way to sit this exam)"
                      danger
                      onYes={() =>
                        void act.run(
                          I.postProctoringNoticeWithdraw(asm),
                          "POST",
                          undefined,
                          "Consent withdrawn. Ask the examination office for an alternative.",
                        )
                      }
                    />
                  </>
                ) : (
                  <>
                    <label className="flex min-h-[44px] items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={read}
                        onChange={(e) => setRead(e.target.checked)}
                      />{" "}
                      I have read what will be recorded and agree
                    </label>
                    <Go
                      busy={act.busy}
                      disabled={!read}
                      onClick={() =>
                        void act.run(
                          I.postProctoringNoticeAccept(asm),
                          "POST",
                          { version: num(nt.version) },
                          "Thank you. Your consent is recorded.",
                        )
                      }
                    >
                      Accept
                    </Go>
                    {!read && (
                      <p className="text-xs text-ink/60">
                        Accepting is off until you tick the box.
                      </p>
                    )}
                  </>
                )}
                {bool(notice.data?.accepted) && (
                  <div className="space-y-2">
                    <Go onClick={() => void start()}>Start the exam browser</Go>
                    <Go quiet onClick={() => void browserCheck()}>
                      Check that this browser is allowed
                    </Go>
                    {lerr && (
                      <p role="alert" className="text-sm text-red-700">
                        {lerr}
                      </p>
                    )}
                    {check && (
                      <p role="status" className="text-sm">
                        {check}
                      </p>
                    )}
                    {launch && (
                      <div
                        role="status"
                        className="rounded border border-line bg-white p-3 text-sm"
                      >
                        <p className="font-medium">Your exam browser is ready.</p>
                        {str(launch.url ?? launch.launchUrl) && (
                          <a
                            className="underline"
                            href={str(launch.url ?? launch.launchUrl)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open the exam browser
                          </a>
                        )}
                        {str(launch.expiresAt) && (
                          <p className="text-xs">Use it before {stamp(str(launch.expiresAt))}.</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
