// B10 — Data protection desk. Routes: /registry-b10-dpr/catalogue, /assessments, /dpo, /requests(+/:id/verify|draft|approve|release|reissue), /incidents(+/:id/harm|review|review/sign-off)
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone } from "../b9/b9ui";
import { Tbl } from "./b10ui";

const BASE = "/registry-b10-dpr";
type Cat = {
  questions: Record<string, { key: string; label: string }[]>;
  exemptions: { code: string; label: string; types: string[] }[];
  authority: string[];
  harmKinds: string[];
};
type Asm = {
  id: string;
  kind: string;
  outcome: string;
  rationale: string;
  status: string;
  assessedBy: string;
  approvedBy: string;
  approvedAt: string | null;
  reviewDue: string | null;
  current: boolean;
  reviewOverdue: boolean;
}[];
type Dpo = {
  candidates: { id: string; name: string }[];
  rows: {
    id: string;
    name: string;
    appointedBy: string;
    startDate: string;
    endDate: string | null;
    active: boolean;
    note: string;
  }[];
};
type Req = {
  id: string;
  type: string;
  details: string;
  status: string;
  dueAt: string;
  requester: string;
  check: {
    outcome: string;
    onBehalf: boolean;
    actingName: string;
    authorityKind: string;
    note: string;
  } | null;
  response: {
    status: string;
    summary: string;
    exemptionCode: string | null;
    draftedById: string;
    opened: boolean;
  } | null;
}[];
type Inc = {
  id: string;
  ref: string;
  title: string;
  status: string;
  severity: string;
  affectsPersonalData: boolean;
  notifyRegulatorBy: string | null;
  harm: { score: number; outcome: string } | null;
  review: {
    status: string;
    rootCause: string;
    whatWorked: string;
    whatFailed: string;
    actions: { text: string; owner: string; due: string }[];
  } | null;
}[];

function Assessments({ cat }: { cat: Cat }) {
  const q = useGet<Asm>(`${BASE}/assessments`);
  const [kind, setKind] = useState("");
  const [ans, setAns] = useState<Record<string, boolean>>({});
  const [why, setWhy] = useState("");
  const act = useAction(() => {
    q.reload();
    setWhy("");
  });
  const qs = kind ? cat.questions[kind] : [];
  return (
    <div className="space-y-3">
      <Card title="Record an applicability assessment">
        <div className="space-y-3">
          <SelectField
            label="Assessment"
            value={kind}
            onChange={(v) => {
              setKind(v);
              setAns({});
            }}
            blank="Choose…"
            options={[
              { id: "registration", label: "Controller / processor registration" },
              { id: "dpo", label: "Data protection officer" },
            ]}
          />
          {qs.map((x) => (
            <fieldset key={x.key} className="text-sm">
              <legend className="font-medium">{x.label}</legend>
              <label className="mr-4">
                <input
                  type="radio"
                  name={x.key}
                  checked={ans[x.key] === true}
                  onChange={() => setAns((a) => ({ ...a, [x.key]: true }))}
                />{" "}
                Yes<span className="sr-only"> — {x.label}</span>
              </label>
              <label>
                <input
                  type="radio"
                  name={x.key}
                  checked={ans[x.key] === false}
                  onChange={() => setAns((a) => ({ ...a, [x.key]: false }))}
                />{" "}
                No<span className="sr-only"> — {x.label}</span>
              </label>
            </fieldset>
          ))}
          {kind && <TextArea label="How you reached the outcome" value={why} onChange={setWhy} />}
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/assessments`,
                "POST",
                { kind, answers: ans, rationale: why },
                "Assessment recorded. A second person must approve it.",
              )
            }
            disabled={
              !kind || qs.some((x) => typeof ans[x.key] !== "boolean") || why.trim().length < 20
            }
            why="Answer every question and explain the outcome."
            busy={act.busy}
          >
            Record assessment
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No assessments yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li key={a.id} className="border border-line bg-white p-3 text-sm">
                  <p>
                    <strong>{words(a.kind)}</strong> ·{" "}
                    {a.outcome === "required" ? "Required" : "Not required"}{" "}
                    <Pill text={words(a.status)} tone={statusTone(a.status)} />
                    {a.current && <Pill text="Current" tone="ok" />}
                    {a.reviewOverdue && <Pill text="Review overdue" tone="danger" />}
                  </p>
                  <p>{a.rationale}</p>
                  <p className="text-xs text-ink/65">
                    By {a.assessedBy}
                    {a.approvedBy
                      ? ` · approved by ${a.approvedBy} ${day(a.approvedAt)} · review due ${day(a.reviewDue)}`
                      : ""}
                  </p>
                  {a.status === "draft" && (
                    <ActionButton
                      onClick={() =>
                        void act.run(`${BASE}/assessments/${a.id}/approve`, "POST", {}, "Approved.")
                      }
                      busy={act.busy}
                    >{`Approve ${a.kind} assessment`}</ActionButton>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function DpoTab() {
  const q = useGet<Dpo>(`${BASE}/dpo`);
  const [u, setU] = useState("");
  const [d, setD] = useState("");
  const [n, setN] = useState("");
  const [rn, setRn] = useState("");
  const act = useAction(() => {
    q.reload();
    setN("");
  });
  return (
    <Loaded q={q}>
      {(x) => (
        <div className="space-y-3">
          <Card title="Appoint the data protection officer">
            <div className="space-y-3">
              <SelectField
                label="Appointee"
                value={u}
                onChange={setU}
                blank="Choose…"
                options={x.candidates.map((c) => ({ id: c.id, label: c.name }))}
              />
              <DateBox label="Start date" value={d} onChange={setD} />
              <DateBox label="Regulator told on (optional)" value={rn} onChange={setRn} />
              <TextBox label="Terms of appointment" value={n} onChange={setN} />
              <ActionButton
                onClick={() =>
                  void act.run(
                    `${BASE}/dpo`,
                    "POST",
                    { userId: u, startDate: d, note: n, regulatorNotifiedAt: rn || undefined },
                    "Appointment recorded.",
                  )
                }
                disabled={!u || !d}
                why="Choose the appointee and a start date."
                busy={act.busy}
              >
                Appoint
              </ActionButton>
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Card>
          <Tbl
            caption="Appointments"
            empty="Nobody has been appointed yet."
            rows={x.rows}
            cols={[
              { head: "Officer", cell: (r) => r.name },
              { head: "From", cell: (r) => day(r.startDate) },
              { head: "To", cell: (r) => (r.endDate ? day(r.endDate) : "Current") },
              { head: "Appointed by", cell: (r) => r.appointedBy },
              { head: "Terms", cell: (r) => r.note },
            ]}
          />
        </div>
      )}
    </Loaded>
  );
}

function RequestsTab({ cat }: { cat: Cat }) {
  const q = useGet<Req>(`${BASE}/requests`);
  const [id, setId] = useState("");
  const [onB, setOnB] = useState(false);
  const [nm, setNm] = useState("");
  const [rel, setRel] = useState("");
  const [ak, setAk] = useState("");
  const [ar, setAr] = useState("");
  const [chk, setChk] = useState("verified");
  const [cn, setCn] = useState("");
  const [sum, setSum] = useState("");
  const [ex, setEx] = useState("");
  const [exn, setExn] = useState("");
  const [an, setAn] = useState("");
  const [code, setCode] = useState("");
  const act = useAction(() => q.reload());
  const run = async (p: string, b: unknown, ok: string) => {
    setCode("");
    const good = await act.run(`${BASE}/requests/${id}/${p}`, "POST", b, ok);
    return good;
  };
  const rel2 = async (p: "release" | "reissue") => {
    setCode("");
    try {
      const { apiFetch } = await import("../../../lib/api");
      const out = (await apiFetch(`${BASE}/requests/${id}/${p}`, {
        method: "POST",
        body: "{}",
      })) as { code: string };
      setCode(out.code);
      q.reload();
    } catch (e) {
      act.clear();
      alert((e as Error).message);
    }
  };
  return (
    <Loaded q={q}>
      {(rows) => {
        const r = rows.find((x) => x.id === id);
        return (
          <div className="space-y-3">
            <SelectField
              label="Data request"
              value={id}
              onChange={setId}
              blank="Choose a request…"
              options={rows.map((x) => ({
                id: x.id,
                label: `${x.requester} — ${words(x.type)} (${words(x.status)}, due ${day(x.dueAt)})`,
              }))}
            />
            {r && (
              <>
                <Card title={`${words(r.type)} request from ${r.requester}`}>
                  <p className="text-sm">{r.details || "No details given."}</p>
                  <p className="mt-1 text-sm">
                    Identity check:{" "}
                    {r.check ? (
                      <Pill
                        text={
                          r.check.outcome === "verified"
                            ? `Verified${r.check.onBehalf ? ` (acting: ${r.check.actingName})` : ""}`
                            : "Failed"
                        }
                        tone={r.check.outcome === "verified" ? "ok" : "danger"}
                      />
                    ) : (
                      <Pill text="Not done" tone="warn" />
                    )}{" "}
                    · Response:{" "}
                    {r.response ? (
                      <Pill text={words(r.response.status)} tone={statusTone(r.response.status)} />
                    ) : (
                      <Pill text="None" />
                    )}
                  </p>
                </Card>
                {!r.response && !["completed", "rejected"].includes(r.status) && (
                  <Card title="1. Who is asking?">
                    <div className="space-y-3">
                      <label className="flex gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={onB}
                          onChange={(e) => setOnB(e.target.checked)}
                        />{" "}
                        Someone is asking on behalf of the data subject
                      </label>
                      {onB && (
                        <>
                          <TextBox label="Name of the person acting" value={nm} onChange={setNm} />
                          <TextBox
                            label="Relationship to the data subject"
                            value={rel}
                            onChange={setRel}
                          />
                          <SelectField
                            label="Authority shown"
                            value={ak}
                            onChange={setAk}
                            blank="Choose…"
                            options={cat.authority.map((a) => ({ id: a, label: words(a) }))}
                          />
                          <TextBox label="Document reference seen" value={ar} onChange={setAr} />
                        </>
                      )}
                      <SelectField
                        label="Check outcome"
                        value={chk}
                        onChange={setChk}
                        options={[
                          { id: "verified", label: "Verified" },
                          { id: "failed", label: "Failed" },
                        ]}
                      />
                      <TextBox label="Check note" value={cn} onChange={setCn} />
                      <ActionButton
                        onClick={() =>
                          void run(
                            "verify",
                            {
                              onBehalf: onB,
                              actingName: nm,
                              relationship: rel,
                              authorityKind: ak,
                              authorityRef: ar,
                              outcome: chk,
                              note: cn,
                            },
                            "Check recorded.",
                          )
                        }
                        busy={act.busy}
                      >
                        Record identity check
                      </ActionButton>
                    </div>
                  </Card>
                )}
                {r.check && !r.response && !["completed", "rejected"].includes(r.status) && (
                  <Card title="2. Draft the response">
                    <div className="space-y-3">
                      <TextArea
                        label="Response to the data subject"
                        value={sum}
                        onChange={setSum}
                      />
                      <SelectField
                        label="Exemption (only if refusing)"
                        value={ex}
                        onChange={setEx}
                        blank="No exemption — fulfil the request"
                        options={cat.exemptions
                          .filter((e) => e.types.includes(r.type))
                          .map((e) => ({ id: e.code, label: e.label }))}
                      />
                      {ex && (
                        <TextArea label="How the exemption applies" value={exn} onChange={setExn} />
                      )}
                      <ActionButton
                        onClick={() =>
                          void run(
                            "draft",
                            { summary: sum, exemptionCode: ex || undefined, exemptionNote: exn },
                            "Draft saved. A second person must approve it.",
                          )
                        }
                        disabled={sum.trim().length < 10}
                        why="Write the response."
                        busy={act.busy}
                      >
                        Save draft
                      </ActionButton>
                    </div>
                  </Card>
                )}
                {r.response?.status === "drafted" && (
                  <Card title="3. Approve the response">
                    <p className="text-sm">
                      {r.response.exemptionCode ? `Refusal (${r.response.exemptionCode}): ` : ""}
                      {r.response.summary}
                    </p>
                    <div className="mt-2 space-y-2">
                      <TextBox label="Approval note" value={an} onChange={setAn} />
                      <div className="flex gap-2">
                        <ActionButton
                          onClick={() =>
                            void run("approve", { approve: true, note: an }, "Approved.")
                          }
                          busy={act.busy}
                        >
                          Approve response
                        </ActionButton>
                        <ActionButton
                          kind="warn"
                          onClick={() =>
                            void run("approve", { approve: false, note: an }, "Sent back.")
                          }
                          busy={act.busy}
                        >
                          Send back
                        </ActionButton>
                      </div>
                    </div>
                  </Card>
                )}
                {r.response?.status === "approved" && (
                  <Card title="4. Release">
                    <ActionButton onClick={() => void rel2("release")}>
                      Release securely
                    </ActionButton>
                  </Card>
                )}
                {r.response?.status === "released" && (
                  <Card title="Released">
                    <p className="text-sm">
                      {r.response.opened
                        ? "The data subject has opened the response."
                        : "Waiting for the data subject to open it with their code."}
                    </p>
                    {!r.response.opened && (
                      <ActionButton kind="plain" onClick={() => void rel2("reissue")}>
                        Issue a new code
                      </ActionButton>
                    )}
                  </Card>
                )}
                {code && (
                  <p role="status" className="border border-gold bg-gold/10 p-3 text-sm">
                    Give the data subject this code in person or by phone. It is shown once:{" "}
                    <strong className="font-mono text-lg">{code}</strong>
                  </p>
                )}
              </>
            )}
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}

function BreachesTab({ cat }: { cat: Cat }) {
  const q = useGet<Inc>(`${BASE}/incidents`);
  const [id, setId] = useState("");
  const [lk, setLk] = useState("3");
  const [sv, setSv] = useState("3");
  const [sj, setSj] = useState("0");
  const [kinds, setKinds] = useState<string[]>([]);
  const [mit, setMit] = useState("");
  const [rc, setRc] = useState("");
  const [ww, setWw] = useState("");
  const [wf, setWf] = useState("");
  const [at, setAt] = useState("");
  const [ao, setAo] = useState("");
  const [ad, setAd] = useState("");
  const act = useAction(() => q.reload());
  const nums = ["1", "2", "3", "4", "5"].map((n) => ({ id: n, label: n }));
  return (
    <Loaded q={q}>
      {(rows) => {
        const i = rows.find((x) => x.id === id);
        return (
          <div className="space-y-3">
            <SelectField
              label="Security incident"
              value={id}
              onChange={setId}
              blank="Choose an incident…"
              options={rows.map((x) => ({
                id: x.id,
                label: `${x.ref} — ${x.title} (${words(x.status)})`,
              }))}
            />
            {i && (
              <>
                <Card title="Breach risk and harm assessment">
                  <p className="text-sm">
                    {i.affectsPersonalData
                      ? "Involves personal data."
                      : "Not marked as involving personal data."}{" "}
                    {i.harm && (
                      <>
                        Current result:{" "}
                        <Pill
                          text={`Score ${i.harm.score}: ${words(i.harm.outcome)}`}
                          tone={
                            i.harm.outcome === "notify_regulator"
                              ? "danger"
                              : i.harm.outcome === "notify_subjects"
                                ? "warn"
                                : "ok"
                          }
                        />
                      </>
                    )}
                    {i.notifyRegulatorBy && <> Regulator deadline {day(i.notifyRegulatorBy)}.</>}
                  </p>
                  <div className="mt-2 space-y-3">
                    <SelectField
                      label="Likelihood of harm (1–5)"
                      value={lk}
                      onChange={setLk}
                      options={nums}
                    />
                    <SelectField
                      label="Severity of harm (1–5)"
                      value={sv}
                      onChange={setSv}
                      options={nums}
                    />
                    <TextBox
                      label="People who may be affected"
                      value={sj}
                      onChange={setSj}
                      type="number"
                    />
                    <fieldset className="text-sm">
                      <legend className="font-medium">Kinds of data involved</legend>
                      <div className="flex flex-wrap gap-3">
                        {cat.harmKinds.map((k) => (
                          <label key={k}>
                            <input
                              type="checkbox"
                              checked={kinds.includes(k)}
                              onChange={(e) =>
                                setKinds((a) =>
                                  e.target.checked ? [...a, k] : a.filter((x) => x !== k),
                                )
                              }
                            />{" "}
                            {words(k)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <TextArea
                      label="What has been done to reduce harm"
                      value={mit}
                      onChange={setMit}
                    />
                    <ActionButton
                      onClick={() =>
                        void act.run(
                          `${BASE}/incidents/${i.id}/harm`,
                          "POST",
                          {
                            likelihood: +lk,
                            severity: +sv,
                            subjects: +sj,
                            dataKinds: kinds,
                            mitigations: mit,
                          },
                          "Assessment saved.",
                        )
                      }
                      disabled={!kinds.length || mit.trim().length < 10}
                      why="Choose the data kinds and describe the mitigation."
                      busy={act.busy}
                    >
                      Save harm assessment
                    </ActionButton>
                  </div>
                </Card>
                <Card title="Post-incident review">
                  {i.review?.status === "signed_off" ? (
                    <p className="text-sm">Signed off. Root cause: {i.review.rootCause}</p>
                  ) : (
                    <div className="space-y-3">
                      {i.review && (
                        <p className="text-sm">
                          A draft exists: root cause “{i.review.rootCause}”.{" "}
                          <ActionButton
                            kind="plain"
                            onClick={() =>
                              void act.run(
                                `${BASE}/incidents/${i.id}/review/sign-off`,
                                "POST",
                                {},
                                "Review signed off.",
                              )
                            }
                            busy={act.busy}
                          >
                            Sign off review
                          </ActionButton>
                        </p>
                      )}
                      <TextArea label="Root cause" value={rc} onChange={setRc} />
                      <TextArea label="What worked" value={ww} onChange={setWw} />
                      <TextArea label="What failed" value={wf} onChange={setWf} />
                      <TextBox label="Action to take" value={at} onChange={setAt} />
                      <TextBox label="Action owner" value={ao} onChange={setAo} />
                      <DateBox label="Action due" value={ad} onChange={setAd} />
                      <ActionButton
                        onClick={() =>
                          void act.run(
                            `${BASE}/incidents/${i.id}/review`,
                            "POST",
                            {
                              rootCause: rc,
                              whatWorked: ww,
                              whatFailed: wf,
                              actions: [{ text: at, owner: ao, due: ad }],
                            },
                            "Review saved. A second person must sign it off.",
                          )
                        }
                        disabled={!rc || !ww || !wf || !at || !ao || !ad}
                        why="Fill in every box."
                        busy={act.busy}
                      >
                        Save review
                      </ActionButton>
                    </div>
                  )}
                </Card>
              </>
            )}
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}

type BSet = {
  id: string;
  label: string;
  location: string;
  takenAt: string;
  retentionDays: number;
  expiresAt: string;
  state: string;
  flaggedErasures: number;
  registeredBy: string;
  destroyedBy: string;
  destroyNote: string;
};
type Hold = {
  id: string;
  kind: string;
  subjectRef: string;
  requestId: string | null;
  erasedAt: string;
  status: string;
  clearedNote: string;
  stillInBackups: { id: string; label: string; expiresAt: string }[];
  clearsOn: string | null;
};
type Holds = { rows: Hold[]; unflagged: { id: string; details: string }[] };
// DPR-032: backup sets, erasures flagged until every backup containing them has expired, restore check.
function BackupsTab() {
  const sets = useGet<BSet[]>(`${BASE}/backups`);
  const holds = useGet<Holds>(`${BASE}/backup-holds`);
  const [lb, setLb] = useState("");
  const [loc, setLoc] = useState("");
  const [tk, setTk] = useState("");
  const [rd, setRd] = useState("30");
  const [ref, setRef] = useState("");
  const [er, setEr] = useState("");
  const [reqId, setReqId] = useState("");
  const [dn, setDn] = useState<Record<string, string>>({});
  const [chk, setChk] = useState("");
  const act = useAction(() => {
    sets.reload();
    holds.reload();
  });
  return (
    <div className="space-y-3">
      <Card title="Register a backup set">
        <div className="space-y-3">
          <TextBox label="Backup name" value={lb} onChange={setLb} />
          <TextBox label="Where it is kept" value={loc} onChange={setLoc} />
          <DateBox label="Date taken" value={tk} onChange={setTk} />
          <TextBox label="Kept for (days)" value={rd} onChange={setRd} type="number" />
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/backups`,
                "POST",
                { label: lb, location: loc, takenAt: tk, retentionDays: Number(rd) },
                "Backup registered.",
              )
            }
            disabled={!lb || !tk}
            why="Name the backup and give the date it was taken."
            busy={act.busy}
          >
            Register backup
          </ActionButton>
        </div>
      </Card>
      <Loaded q={sets}>
        {(rows) => (
          <Tbl
            caption="Backup sets"
            empty="No backup sets registered."
            rows={rows}
            cols={[
              {
                head: "Backup",
                cell: (r) => (
                  <span>
                    <strong>{r.label}</strong>
                    <br />
                    <span className="text-xs">{r.location}</span>
                  </span>
                ),
              },
              { head: "Taken", cell: (r) => day(r.takenAt) },
              { head: "Expires", cell: (r) => day(r.expiresAt) },
              {
                head: "State",
                cell: (r) => (
                  <Pill text={words(r.state)} tone={r.state === "active" ? "warn" : "ok"} />
                ),
              },
              { head: "Erasures still inside", cell: (r) => r.flaggedErasures },
              {
                head: "Actions",
                cell: (r) =>
                  r.state === "destroyed" ? (
                    <span className="text-xs">Destroyed by {r.destroyedBy}</span>
                  ) : (
                    <div className="space-y-1">
                      <ActionButton
                        kind="plain"
                        onClick={() => setChk(r.id)}
                      >{`Restore check ${r.label}`}</ActionButton>
                      {r.state === "active" && (
                        <>
                          <TextBox
                            label={`Destruction note for ${r.label}`}
                            value={dn[r.id] ?? ""}
                            onChange={(v) => setDn((d) => ({ ...d, [r.id]: v }))}
                          />
                          <ActionButton
                            kind="plain"
                            onClick={() =>
                              void act.run(
                                `${BASE}/backups/${r.id}/destroy`,
                                "POST",
                                { note: dn[r.id] ?? "" },
                                "Destruction recorded.",
                              )
                            }
                            busy={act.busy}
                          >{`Record destruction of ${r.label}`}</ActionButton>
                        </>
                      )}
                    </div>
                  ),
              },
            ]}
          />
        )}
      </Loaded>
      {chk && <RestoreCheck id={chk} />}
      <Card title="Flag an erasure against backups">
        <div className="space-y-3">
          <TextBox label="What was erased" value={ref} onChange={setRef} />
          <DateBox label="Erased on" value={er} onChange={setEr} />
          <Loaded q={holds}>
            {(h) => (
              <SelectField
                label="Erasure request (optional)"
                value={reqId}
                onChange={setReqId}
                blank="Not tied to a request"
                options={h.unflagged.map((u) => ({
                  id: u.id,
                  label: `${u.id} ${u.details}`.slice(0, 80),
                }))}
              />
            )}
          </Loaded>
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/backup-holds`,
                "POST",
                {
                  kind: "erasure",
                  subjectRef: ref,
                  erasedAt: er || undefined,
                  requestId: reqId || undefined,
                },
                "Erasure flagged.",
              )
            }
            disabled={ref.trim().length < 5}
            why="Say what was erased."
            busy={act.busy}
          >
            Flag erasure
          </ActionButton>
          <ActionButton
            kind="plain"
            onClick={() =>
              void act.run(
                `${BASE}/backup-holds/reconcile`,
                "POST",
                {},
                "Flags reconciled against backup expiry.",
              )
            }
            busy={act.busy}
          >
            Reconcile flags
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={holds}>
        {(h) => (
          <Tbl
            caption="Erasure flags"
            empty="No erasures flagged."
            rows={h.rows}
            cols={[
              {
                head: "Erased",
                cell: (r) => (
                  <span>
                    {r.subjectRef}
                    <br />
                    <span className="text-xs">{day(r.erasedAt)}</span>
                  </span>
                ),
              },
              {
                head: "Status",
                cell: (r) => (
                  <Pill
                    text={r.status === "flagged" ? "Flagged: still in backups" : "Cleared"}
                    tone={r.status === "flagged" ? "warn" : "ok"}
                  />
                ),
              },
              {
                head: "Still held in",
                cell: (r) =>
                  r.stillInBackups.length
                    ? r.stillInBackups.map((b) => b.label).join(", ")
                    : "None",
              },
              { head: "Clears on", cell: (r) => (r.clearsOn ? day(r.clearsOn) : r.clearedNote) },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
function RestoreCheck({ id }: { id: string }) {
  const q = useGet<{
    backup: string;
    live: boolean;
    reapply: { id: string; subjectRef: string }[];
    instruction: string;
  }>(`${BASE}/backups/${id}/restore-check`);
  return (
    <Loaded q={q}>
      {(x) => (
        <Card title={`Restore check: ${x.backup}`}>
          <p className="text-sm">{x.instruction}</p>
          <ul className="list-disc pl-5 text-sm">
            {x.reapply.map((r) => (
              <li key={r.id}>{r.subjectRef}</li>
            ))}
          </ul>
        </Card>
      )}
    </Loaded>
  );
}

export default function DprDeskScreen() {
  const [tab, setTab] = useState("assess");
  const cat = useGet<Cat>(`${BASE}/catalogue`);
  const tabs = [
    { id: "assess", label: "Applicability" },
    { id: "dpo", label: "DPO appointment" },
    { id: "requests", label: "Data requests" },
    { id: "breaches", label: "Breaches" },
    { id: "backups", label: "Backups" },
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data governance desk"
        intro="Assessments, the data protection officer, data subject requests and breach handling. Each decision needs a second person."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Data governance desk sections" />
      <Loaded q={cat}>
        {(c) => (
          <TabPanel id={tab}>
            {tab === "assess" && <Assessments cat={c} />}
            {tab === "dpo" && <DpoTab />}
            {tab === "requests" && <RequestsTab cat={c} />}
            {tab === "breaches" && <BreachesTab cat={c} />}
            {tab === "backups" && <BackupsTab />}
          </TabPanel>
        )}
      </Loaded>
    </div>
  );
}
