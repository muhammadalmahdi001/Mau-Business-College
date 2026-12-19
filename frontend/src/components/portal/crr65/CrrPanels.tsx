// A65 CRR — Certificate office: the approval chain, revoking and reinstating certificates, grade corrections, share links, and checking a share link.
// Real routes (under /registry-certificates): GET|PUT /chain, POST|GET /requests/:id/chain, POST /requests/:id/chain/decide, GET /revocation-codes, POST /certificates/:id/revoke,
// POST /revocations/:id/reinstate, GET /certificates/:id/revocations, POST /certificates/:id/correct, GET /certificates/:id/corrections, POST|GET /certificates/:id/share,
// POST /share-links/:id/revoke, GET /share/:token.
// Reads GET /certificate-ops/issue-requests to list certificates and requests.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Section } from "../ui62";
import { Z } from "./crrRoutes";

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
const ROLES = [
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
].map((r) => ({ id: r, label: nice(r) }));
const CERTS = "/certificate-ops/issue-requests";

function useIssued() {
  const q = useGet<unknown>(CERTS);
  const rows = rowsOf(q.data, "items", "requests");
  const label = (r: Rec) =>
    `${str(r.studentName ?? r.learnerName ?? "Learner")} · ${str(r.courseTitle ?? r.course ?? "course")} · ${nice(str(r.status))} · ${dayOnly(str(r.createdAt))}`;
  return {
    q,
    rows,
    issued: rows
      .filter((r) => str(r.certificateId))
      .map((r) => ({ id: str(r.certificateId), label: label(r) })),
    all: rows.map((r) => ({ id: str(r.id), label: label(r) })),
  };
}

export function ApprovalChainPanel() {
  const [n, setN] = useState(0);
  const chain = useGet<Rec>(Z.getChain, [n]);
  const { all, q: reqs } = useIssued();
  const act = useAction(() => setN((x) => x + 1));
  const [roles, setRoles] = useState<string[] | null>(null);
  const [req, setReq] = useState("");
  const status = useGet<Rec>(req ? Z.getRequestsChain(req) : null, [req, n]);
  const [note, setNote] = useState("");
  const cur = roles ?? asArr<string>(chain.data?.roles);
  const steps = rowsOf(status.data, "steps");
  const add = (r: string) => !cur.includes(r) && cur.length < 4 && setRoles([...cur, r]);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Panel
        title="Who must approve a certificate, in order"
        note="Up to four people sign in turn. Changing this affects chains started from now on."
      >
        <Loaded q={chain}>
          {() => (
            <div className="space-y-2">
              <ol className="space-y-1 text-sm">
                {cur.map((r, i) => (
                  <li
                    key={r}
                    className="flex items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {i + 1}. {nice(r)}
                    </span>
                    <Go quiet onClick={() => setRoles(cur.filter((x) => x !== r))}>
                      Remove
                    </Go>
                  </li>
                ))}
              </ol>
              {cur.length === 0 && <Empty>No approvers yet.</Empty>}
              <Select
                label="Add an approver"
                value=""
                onChange={add}
                options={ROLES.filter((r) => !cur.includes(r.id))}
                none={cur.length >= 4 ? "Four is the most" : "Choose a role…"}
                disabled={cur.length >= 4}
              />
              <TwoStep
                label="Save the order"
                sure="Yes, save it"
                disabled={cur.length === 0 || roles === null}
                onYes={() =>
                  void act.run(Z.putChain, "PUT", { roles: cur }, "Approval order saved.")
                }
              />
              {(cur.length === 0 || roles === null) && (
                <p className="text-xs text-ink/60">
                  Saving is off until the list has been changed and has at least one approver.
                </p>
              )}
            </div>
          )}
        </Loaded>
      </Panel>
      <Section title="Follow one request through the chain">
        <Loaded q={reqs}>
          {() => (
            <Select
              label="Certificate request"
              value={req}
              onChange={setReq}
              options={all}
              none={all.length ? "Choose a request…" : "No requests"}
            />
          )}
        </Loaded>
        {req && (
          <Loaded q={status}>
            {() => (
              <div className="space-y-2">
                {steps.length === 0 ? (
                  <Empty>The chain has not started for this request.</Empty>
                ) : (
                  <ol className="space-y-1 text-sm">
                    {steps.map((s, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                      >
                        <span>
                          {i + 1}. {nice(str(s.role))}
                          {str(s.decidedByName) ? ` · ${str(s.decidedByName)}` : ""}
                        </span>
                        <StatusPill status={str(s.status)} />
                      </li>
                    ))}
                  </ol>
                )}
                <div className="flex flex-wrap gap-2">
                  {steps.length === 0 && (
                    <Go
                      busy={act.busy}
                      onClick={() =>
                        void act.run(Z.postRequestsChain(req), "POST", undefined, "Chain started.")
                      }
                    >
                      Start the chain
                    </Go>
                  )}
                  {steps.length > 0 && (
                    <>
                      <Field
                        label="Note (needed to refuse)"
                        value={note}
                        onChange={setNote}
                        max={500}
                      />
                      <Go
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            Z.postRequestsChainDecide(req),
                            "POST",
                            { approve: true, note: note.trim() || null },
                            "Approved at this step.",
                          )
                        }
                      >
                        Approve this step
                      </Go>
                      <TwoStep
                        label="Refuse"
                        sure="Yes, refuse"
                        danger
                        disabled={note.trim().length < 5}
                        onYes={() =>
                          void act.run(
                            Z.postRequestsChainDecide(req),
                            "POST",
                            { approve: false, note: note.trim() },
                            "Refused.",
                          )
                        }
                      />
                      {note.trim().length < 5 && (
                        <p className="text-xs text-ink/60">Refusing is off until you write why.</p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function RevocationPanel() {
  const { q, issued } = useIssued();
  const codes = useGet<unknown>(Z.getRevocationCodes);
  const [cert, setCert] = useState("");
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(cert ? Z.getCertificatesRevocations(cert) : null, [cert, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [code, setCode] = useState("");
  const [detail, setDetail] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const list = rowsOf(hist.data, "items");
  const opts = asArr<string>(codes.data).map((c) => ({ id: c, label: nice(c) }));
  const problem = !cert
    ? "Choose the certificate."
    : !code
      ? "Choose the reason."
      : detail.trim().length < 15
        ? "Explain what happened (15+ letters)."
        : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        A revoked certificate stops verifying everywhere and every share link for it is switched
        off. It can be reinstated, and every step is recorded.
      </Banner>
      <Status act={act} />
      <Loaded q={q}>
        {() => (
          <Select
            label="Certificate"
            value={cert}
            onChange={setCert}
            options={issued}
            none={issued.length ? "Choose a certificate…" : "No certificates have been issued"}
          />
        )}
      </Loaded>
      {cert && (
        <>
          <Section title="History of this certificate">
            <Loaded q={hist}>
              {() =>
                list.length === 0 ? (
                  <Empty>It has never been revoked.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {list.map((r) => {
                      const id = str(r.id);
                      return (
                        <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-medium">{nice(str(r.reasonCode))}</span>
                            <StatusPill status={str(r.reinstatedAt) ? "reinstated" : "revoked"} />
                          </div>
                          <p>{str(r.detail)}</p>
                          <p className="text-xs text-ink/65">{stamp(str(r.createdAt))}</p>
                          {!str(r.reinstatedAt) && (
                            <div className="mt-2 space-y-2">
                              <Field
                                label="Why reinstate it?"
                                value={note[id] ?? ""}
                                onChange={(v) => setNote({ ...note, [id]: v })}
                                max={500}
                              />
                              <TwoStep
                                label="Reinstate"
                                sure="Yes, reinstate"
                                disabled={(note[id] ?? "").trim().length < 10}
                                onYes={() =>
                                  void act.run(
                                    Z.postRevocationsReinstate(id),
                                    "POST",
                                    { note: (note[id] ?? "").trim() },
                                    "Certificate reinstated.",
                                  )
                                }
                              />
                              {(note[id] ?? "").trim().length < 10 && (
                                <p className="text-xs text-ink/60">
                                  Reinstating is off until you explain (10+ letters).
                                </p>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Revoke this certificate"
            submit="Revoke it"
            danger
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  Z.postCertificatesRevoke(cert),
                  "POST",
                  { reasonCode: code, detail: detail.trim() },
                  "Certificate revoked.",
                )
              )
                setDetail("");
            }}
          >
            {problem && <p className="text-xs text-ink/60">Revoking is off because: {problem}</p>}
            <Select label="Reason" value={code} onChange={setCode} options={opts} none="Choose…" />
            <Field
              label="What happened"
              value={detail}
              onChange={setDetail}
              area
              rows={3}
              max={1000}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function CorrectionPanel() {
  const { q, issued } = useIssued();
  const [cert, setCert] = useState("");
  const [n, setN] = useState(0);
  const hist = useGet<unknown>(cert ? Z.getCertificatesCorrections(cert) : null, [cert, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [grade, setGrade] = useState("");
  const [why, setWhy] = useState("");
  const list = rowsOf(hist.data, "items");
  const problem = !cert
    ? "Choose the certificate."
    : !grade.trim()
      ? "Enter the correct grade."
      : why.trim().length < 10
        ? "Explain the correction (10+ letters)."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Use this when a grade on an issued certificate is wrong. The old grade is kept in the
        history.
      </Banner>
      <Status act={act} />
      <Loaded q={q}>
        {() => (
          <Select
            label="Certificate"
            value={cert}
            onChange={setCert}
            options={issued}
            none={issued.length ? "Choose a certificate…" : "No certificates have been issued"}
          />
        )}
      </Loaded>
      {cert && (
        <>
          <Section title="Earlier corrections">
            <Loaded q={hist}>
              {() =>
                list.length === 0 ? (
                  <Empty>This certificate has not been corrected.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {list.map((c) => (
                      <li key={str(c.id)} className="rounded border border-line bg-white p-2">
                        {str(c.oldGrade)} → {str(c.newGrade)} · {stamp(str(c.createdAt))}
                        <br />
                        <span className="text-xs text-ink/65">{str(c.reason)}</span>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Correct the grade"
            submit="Correct it"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  Z.postCertificatesCorrect(cert),
                  "POST",
                  { newGrade: grade.trim(), reason: why.trim() },
                  "Certificate corrected.",
                )
              ) {
                setGrade("");
                setWhy("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Correcting is off because: {problem}</p>}
            <Field label="Correct grade" value={grade} onChange={setGrade} max={40} />
            <Field label="Why" value={why} onChange={setWhy} area rows={3} max={500} />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function ShareLinksPanel() {
  const { q, issued } = useIssued();
  const [cert, setCert] = useState("");
  const [n, setN] = useState(0);
  const links = useGet<unknown>(cert ? Z.getCertificatesShare(cert) : null, [cert, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [hours, setHours] = useState("24");
  const [views, setViews] = useState("5");
  const list = rowsOf(links.data, "items", "links");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() => (
          <Select
            label="Certificate"
            value={cert}
            onChange={setCert}
            options={issued}
            none={issued.length ? "Choose a certificate…" : "No certificates have been issued"}
          />
        )}
      </Loaded>
      {cert && (
        <>
          <Section title="Links that exist">
            <Loaded q={links}>
              {() =>
                list.length === 0 ? (
                  <Empty>No share links.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {list.map((l) => (
                      <li
                        key={str(l.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                      >
                        <span>
                          Expires {stamp(str(l.expiresAt))} · opened {num(l.views)} of{" "}
                          {num(l.maxViews)}
                        </span>
                        {!str(l.revokedAt) ? (
                          <TwoStep
                            label="Switch off"
                            sure="Yes, switch it off"
                            danger
                            onYes={() =>
                              void act.run(
                                Z.postShareLinksRevoke(str(l.id)),
                                "POST",
                                undefined,
                                "Link switched off.",
                              )
                            }
                          />
                        ) : (
                          <StatusPill status="revoked" />
                        )}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
          <FormCard
            title="Make a new link"
            submit="Create the link"
            busy={act.busy}
            onSubmit={() =>
              act.run(
                Z.postCertificatesShare(cert),
                "POST",
                { ttlHours: Number(hours), maxViews: Number(views) },
                "Link created. It is sent to the certificate owner’s messages.",
              )
            }
          >
            <Select
              label="Works for"
              value={hours}
              onChange={setHours}
              options={[
                { id: "1", label: "1 hour" },
                { id: "24", label: "1 day" },
                { id: "168", label: "1 week" },
                { id: "720", label: "30 days" },
              ]}
            />
            <Select
              label="Can be opened"
              value={views}
              onChange={setViews}
              options={[
                { id: "1", label: "Once" },
                { id: "5", label: "5 times" },
                { id: "20", label: "20 times" },
              ]}
            />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function CheckLinkPanel() {
  const [text, setText] = useState("");
  const token = (text.trim().split("/").pop() ?? "").split("?")[0];
  const [asked, setAsked] = useState("");
  const q = useGet<Rec>(asked ? Z.getShare(asked) : null, [asked]);
  const c = rec(q.data?.certificate ?? q.data);
  return (
    <div className="space-y-4">
      <Banner>
        Paste a certificate share link, or just its last part, to see whether it is still valid and
        what it shows.
      </Banner>
      <Field label="Share link" value={text} onChange={setText} max={300} />
      <Go disabled={token.length < 8} onClick={() => setAsked(token)}>
        Check it
      </Go>
      {token.length < 8 && (
        <p className="text-xs text-ink/60">Checking is off until the link is pasted.</p>
      )}
      {asked && (
        <Loaded q={q}>
          {() => (
            <div role="status" className="rounded border border-line bg-white p-3 text-sm">
              <p className="font-medium">
                {bool(q.data?.valid ?? true) ? "This link is valid." : "This link is not valid."}
              </p>
              {str(c.studentName ?? c.holder) && <p>Holder: {str(c.studentName ?? c.holder)}</p>}
              {str(c.course ?? c.courseTitle) && <p>Course: {str(c.course ?? c.courseTitle)}</p>}
              {str(c.grade) && <p>Grade: {str(c.grade)}</p>}
              {str(c.code ?? c.certificateCode) && <p>Code: {str(c.code ?? c.certificateCode)}</p>}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}
