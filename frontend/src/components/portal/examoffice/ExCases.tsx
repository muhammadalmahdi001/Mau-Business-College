// A61 EXM — when a candidate does not sit the exam as planned: a re-sit, a supplementary exam with a capped mark, or an absence that is excused or not.
// Real routes (under /registry-exams): POST /assessments/:id/reassessments, GET /reassessments, POST /reassessments/:id/cancel,
// POST /assessments/:id/supplementary, GET /supplementary, POST /supplementary/:id/decide, GET /supplementary/:id/final,
// POST /assessments/:id/absences, POST /assessments/:id/absences/no-shows, GET /assessments/:id/absences, POST /absences/:id/excuse.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep, useCall } from "../ui56";
import { Banner, DateTimeField, NumberField, label as words, num, rec, str } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, Tally, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { intOr, iso, rowsIn, tx } from "../ui61";
import { EX } from "./ExPapers";

const REASONS = [
  { id: "failed", label: "Failed the first sitting" },
  { id: "deferred", label: "Deferred with permission" },
  { id: "illness", label: "Illness" },
  { id: "clash", label: "Timetable clash" },
  { id: "technical", label: "Technical problem" },
  { id: "approved_accommodation", label: "Approved accommodation" },
];
const ABSENCE = [
  { id: "illness", label: "Illness" },
  { id: "bereavement", label: "Bereavement" },
  { id: "transport", label: "Transport" },
  { id: "clash", label: "Timetable clash" },
  { id: "no_reason", label: "No reason given" },
  { id: "other", label: "Another reason" },
];

function Reassessments({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/reassessments?assessmentId=${id}`, [id]);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [at, setAt] = useState("");
  const [venue, setVenue] = useState("");
  const [reason, setReason] = useState("failed");
  const act = useAction(q.reload);
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A candidate";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Re-sits for this assessment">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rowsIn(q.data, "reassessments", "items")}
              empty="No re-sits are scheduled."
              title={(r) => nameOf(str(r.studentId))}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "When", v: stampOf(r.scheduledAt) },
                { k: "Venue", v: tx(r, "venue") },
                { k: "Reason", v: words(tx(r, "reasonCode")) },
              ]}
              actions={(r) =>
                str(r.status) !== "cancelled" && (
                  <TwoStep
                    danger
                    label="Cancel it"
                    sure="Yes, cancel"
                    onYes={() =>
                      act.run(
                        `${EX}/reassessments/${idOf(r)}/cancel`,
                        "POST",
                        undefined,
                        "Re-sit cancelled.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Panel>
      <FormCard
        title="Schedule a re-sit"
        submit="Schedule it"
        busy={act.busy}
        msg={act.msg}
        disabled={!who || !at}
        onSubmit={async () => {
          if (
            await act.run(
              `${EX}/assessments/${id}/reassessments`,
              "POST",
              {
                studentId: who,
                scheduledAt: iso(at),
                venue: venue.trim() || null,
                reasonCode: reason,
              },
              "Re-sit scheduled.",
            )
          ) {
            setWho("");
            setAt("");
          }
        }}
      >
        <PersonPicker
          labelText="Candidate"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
          roles={["STUDENT"]}
        />
        <DateTimeField label="When" value={at} onChange={setAt} />
        <Field label="Venue" value={venue} onChange={setVenue} max={120} />
        <Select label="Why" value={reason} onChange={setReason} options={REASONS} />
      </FormCard>
    </div>
  );
}

function Supplementary({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/supplementary?assessmentId=${id}`, [id]);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [reason, setReason] = useState("failed");
  const [cap, setCap] = useState("50");
  const act = useAction(q.reload);
  const fin = useCall<unknown>();
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A candidate";
  const n = intOr(cap);
  return (
    <div className="space-y-4">
      <Aside>
        A supplementary exam is a second chance after a fail. Its mark is usually capped (for
        example at 50%) so it is fair to those who passed first time.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Supplementary requests">
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rowsIn(q.data, "requests", "items", "supplementary")}
                empty="No requests."
                title={(r) => nameOf(str(r.studentId))}
                status={(r) => tx(r, "status")}
                meta={(r) => [
                  { k: "Reason", v: words(tx(r, "reasonCode")) },
                  {
                    k: "Mark capped at",
                    v: r.markCapPercent ? `${num(r.markCapPercent)}%` : "No cap",
                  },
                  { k: "Asked", v: stampOf(r.createdAt) },
                ]}
                actions={(r) => (
                  <>
                    {str(r.status) === "requested" && (
                      <>
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            act.run(
                              `${EX}/supplementary/${idOf(r)}/decide`,
                              "POST",
                              { approve: true },
                              "Approved.",
                            )
                          }
                        >
                          Approve
                        </Go>
                        <Go
                          danger
                          busy={act.busy}
                          onClick={() =>
                            act.run(
                              `${EX}/supplementary/${idOf(r)}/decide`,
                              "POST",
                              { approve: false },
                              "Declined.",
                            )
                          }
                        >
                          Decline
                        </Go>
                      </>
                    )}
                    {str(r.status) === "approved" && (
                      <button
                        type="button"
                        className="text-sm text-navy underline"
                        onClick={() => fin.call(`${EX}/supplementary/${idOf(r)}/final`)}
                      >
                        What will the final mark be?
                      </button>
                    )}
                  </>
                )}
              />
            )}
          </Loaded>
          {fin.data !== null && (
            <Banner tone="neutral" title="Final mark after the cap">
              {Object.entries(rec(fin.data))
                .map(
                  ([k, v]) => `${words(k.replace(/([A-Z])/g, " $1").toLowerCase())}: ${String(v)}`,
                )
                .join(" · ")}
            </Banner>
          )}
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </Panel>
        <FormCard
          title="Request a supplementary exam"
          submit="Send the request"
          busy={act.busy}
          disabled={!who || (n !== null && (n < 1 || n > 100))}
          onSubmit={async () => {
            if (
              await act.run(
                `${EX}/assessments/${id}/supplementary`,
                "POST",
                { studentId: who, reasonCode: reason, markCapPercent: n },
                "Request sent.",
              )
            )
              setWho("");
          }}
        >
          <PersonPicker
            labelText="Candidate"
            value={who}
            onChange={setWho}
            people={dir.people}
            ok={dir.ok}
            roles={["STUDENT"]}
          />
          <Select label="Why" value={reason} onChange={setReason} options={REASONS} />
          <NumberField
            label="Highest mark they can earn"
            suffix="%"
            value={cap}
            onChange={setCap}
            min={1}
            max={100}
            hint="Leave empty for no cap."
          />
        </FormCard>
      </div>
    </div>
  );
}

function Absences({ id }: { id: string }) {
  const q = useGet<unknown>(`${EX}/assessments/${id}/absences`, [id]);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [reason, setReason] = useState("illness");
  const [evidence, setEvidence] = useState("");
  const [open, setOpen] = useState("");
  const [proof, setProof] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
    setProof("");
  });
  const rows = rowsIn(q.data, "absences", "items");
  const nameOf = (uid: string) => dir.people.find((p) => p.id === uid)?.email ?? "A candidate";
  return (
    <div className="space-y-4">
      <Tally
        items={[
          { k: "Absences recorded", v: String(rows.length) },
          {
            k: "Excused",
            v: String(rows.filter((r) => !!r.excusedAt || str(r.status) === "excused").length),
          },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Absences"
          action={
            <TwoStep
              label="Record everyone who did not sit"
              sure="Yes, record no-shows"
              onYes={() =>
                act.run(
                  `${EX}/assessments/${id}/absences/no-shows`,
                  "POST",
                  undefined,
                  "No-shows recorded.",
                )
              }
            />
          }
        >
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rows}
                empty="Nobody has been recorded absent."
                title={(r) => nameOf(str(r.studentId))}
                status={(r) => (r.excusedAt ? "excused" : tx(r, "status") || "unexcused")}
                meta={(r) => [
                  { k: "Reason", v: words(tx(r, "reasonCode")) },
                  { k: "Evidence", v: tx(r, "evidence") },
                ]}
                actions={(r) =>
                  !r.excusedAt &&
                  str(r.status) !== "excused" && (
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                    >
                      Excuse this absence
                    </button>
                  )
                }
                body={(r) =>
                  open === idOf(r) ? (
                    <div className="space-y-2 border-t border-line pt-2">
                      <Field
                        label="What evidence was accepted"
                        value={proof}
                        onChange={setProof}
                        max={500}
                      />
                      <Go
                        busy={act.busy}
                        disabled={proof.trim().length < 5}
                        onClick={() =>
                          act.run(
                            `${EX}/absences/${idOf(r)}/excuse`,
                            "POST",
                            { evidence: proof.trim() },
                            "Absence excused.",
                          )
                        }
                      >
                        Excuse it
                      </Go>
                    </div>
                  ) : null
                }
              />
            )}
          </Loaded>
          {act.err && (
            <p role="alert" className="text-sm text-red-700">
              {act.err}
            </p>
          )}
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
        </Panel>
        <FormCard
          title="Record an absence"
          submit="Record it"
          busy={act.busy}
          disabled={!who}
          onSubmit={async () => {
            if (
              await act.run(
                `${EX}/assessments/${id}/absences`,
                "POST",
                { studentId: who, reasonCode: reason, evidence: evidence.trim() || null },
                "Absence recorded.",
              )
            ) {
              setWho("");
              setEvidence("");
            }
          }}
        >
          <PersonPicker
            labelText="Candidate"
            value={who}
            onChange={setWho}
            people={dir.people}
            ok={dir.ok}
            roles={["STUDENT"]}
          />
          <Select label="Reason given" value={reason} onChange={setReason} options={ABSENCE} />
          <Field label="Evidence (optional)" value={evidence} onChange={setEvidence} max={500} />
        </FormCard>
      </div>
    </div>
  );
}

export default function ExCases({ assessmentId }: { assessmentId: string }) {
  const [part, setPart] = useState("absences");
  return (
    <div className="space-y-5">
      <Select
        label="Work on"
        value={part}
        onChange={setPart}
        options={[
          { id: "absences", label: "Absences" },
          { id: "reassess", label: "Re-sits" },
          { id: "supp", label: "Supplementary exams" },
        ]}
      />
      {part === "absences" && <Absences id={assessmentId} />}
      {part === "reassess" && <Reassessments id={assessmentId} />}
      {part === "supp" && <Supplementary id={assessmentId} />}
    </div>
  );
}
