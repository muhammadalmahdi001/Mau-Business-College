// A52 — the staff casework desk: the queues that staff (registry, exam office, counselling, support) act on, in one place — appeals, late work, attendance disputes, counselling and adjustments, referrals, exam alternatives.
// Real routes: /appeals, /registry-assignments/late-requests, /registry-attendance/disputes, /wellbeing, /registry-trn/referrals/queue, /registry-int46/proctoring-alternatives.
// Each queue is limited by the server to the roles that may see it: a role without access sees the server's message instead of the list.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import AttendanceDisputeDesk from "../../components/portal/AttendanceDisputeDesk";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  Row,
  TabPanel,
  Tabs,
  useAction,
  useGet,
} from "../../components/portal/ui51";
import {
  OPTS,
  Pick,
  Records,
  asRows,
  localToIso,
  toOpts,
  type Rec,
} from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "appeals", label: "Appeals" },
  { id: "late", label: "Late work" },
  { id: "attendance", label: "Attendance" },
  { id: "care", label: "Counselling and adjustments" },
  { id: "referrals", label: "Referrals" },
  { id: "alt", label: "Exam alternatives" },
];
const closed = (s: unknown) =>
  /upheld|dismissed|approved|rejected|denied|resolved|closed|completed|referred|withdrawn|in_place|cancelled/i.test(
    String(s ?? ""),
  );

/** A small decision form: pick a choice, add a note, save. Extra fields go in `extra`. */
function Decision({
  path,
  method = "POST",
  choices,
  build,
  extra,
  ok,
  onDone,
  noteLabel = "Note",
  noteRequired = true,
}: {
  path: string;
  method?: string;
  choices: { id: string; label: string }[];
  build: (choice: string, note: string, x: Record<string, string>) => unknown;
  extra?: (
    choice: string,
    x: Record<string, string>,
    set: (k: string, v: string) => void,
  ) => React.ReactNode;
  ok: string;
  onDone: (msg: string) => void;
  noteLabel?: string;
  noteRequired?: boolean;
}) {
  const [choice, setChoice] = useState(choices[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [x, setX] = useState<Record<string, string>>({});
  const act = useAction(() => onDone(ok));
  return (
    <form
      className="mt-2 w-full space-y-2 border-t border-line pt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await act.run(path, method, build(choice, note, x), ok);
      }}
    >
      <Pick
        label="Decision"
        required
        value={choice}
        onChange={setChoice}
        options={choices}
        none="Choose…"
      />
      {extra?.(choice, x, (k, v) => setX({ ...x, [k]: v }))}
      <Row label={noteLabel}>
        {(id) => (
          <textarea
            id={id}
            className="input w-full"
            rows={2}
            required={noteRequired}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Row>
      <Notice msg={act.msg} err={act.err} />
      <button
        className="btn-primary disabled:opacity-50"
        disabled={act.busy || !choice || (noteRequired && !note.trim())}
      >
        Save decision
      </button>
    </form>
  );
}

function Queue({
  path,
  title,
  skip,
  actions,
  empty,
  filter,
}: {
  path: string;
  title: string;
  skip?: string[];
  actions: (
    r: Rec,
    done: (m?: string) => void,
    open: string,
    toggle: (id: string) => void,
  ) => React.ReactNode;
  empty: string;
  filter?: { id: string; label: string }[];
}) {
  const [f, setF] = useState(filter?.[0]?.id ?? "");
  const [open, setOpen] = useState("");
  const q = useGet<unknown>(`${path}${f ? `${path.includes("?") ? "&" : "?"}status=${f}` : ""}`, [
    f,
  ]);
  const [flash, setFlash] = useState("");
  const done = (m = "Saved.") => {
    setOpen("");
    setFlash(m);
    q.reload();
  };
  return (
    <PortalSection title={title}>
      {flash && (
        <p role="status" className="mb-2 text-sm text-green-800">
          {flash}
        </p>
      )}
      {filter && (
        <div className="mb-3 max-w-xs">
          <Pick
            label="Show"
            value={f}
            onChange={setF}
            options={filter.filter((x) => x.id)}
            none="All"
          />
        </div>
      )}
      <Loaded q={q}>
        {(d) => (
          <Records
            rows={asRows(d).length ? asRows(d) : asRows(d, "items")}
            skip={skip}
            empty={<p className="text-sm text-ink/70">{empty}</p>}
            actions={(r) => actions(r, done, open, (id) => setOpen(open === id ? "" : id))}
          />
        )}
      </Loaded>
    </PortalSection>
  );
}
const Toggle = ({
  id,
  open,
  toggle,
  label = "Decide",
}: {
  id: string;
  open: string;
  toggle: (id: string) => void;
  label?: string;
}) => (
  <button
    type="button"
    className="text-sm text-navy underline"
    aria-expanded={open === id}
    onClick={() => toggle(id)}
  >
    {open === id ? "Close" : label}
  </button>
);

const Appeals = () => (
  <Queue
    path="/appeals"
    title="Appeals"
    empty="No appeals."
    skip={[
      "studentId",
      "decidedById",
      "evidenceUrl",
      "assessmentId",
      "assignmentId",
      "submissionId",
    ]}
    actions={(r, done, open, toggle) => {
      const id = String(r.id);
      if (closed(r.status)) return null;
      const exam = !!(r.assessmentId || r.assignmentId);
      return (
        <>
          <Toggle id={id} open={open} toggle={toggle} />
          {open === id &&
            (exam ? (
              <Decision
                path={`/appeals/${id}/exam-decision`}
                method="PATCH"
                choices={OPTS(["upheld", "partially_upheld", "dismissed"])}
                noteLabel="Reason (the student will see this)"
                ok="Decision recorded."
                onDone={done}
                extra={(c, x, set) =>
                  c !== "dismissed" ? (
                    <Row label="New score (optional)">
                      {(i) => (
                        <input
                          id={i}
                          type="number"
                          min={0}
                          step="0.5"
                          className="input w-32"
                          value={x.score ?? ""}
                          onChange={(e) => set("score", e.target.value)}
                        />
                      )}
                    </Row>
                  ) : null
                }
                build={(c, n, x) => ({
                  outcome: c,
                  decision: n,
                  ...(x.score ? { proposedScore: Number(x.score) } : {}),
                })}
              />
            ) : (
              <Decision
                path={`/appeals/${id}/decision`}
                method="PATCH"
                choices={[{ id: "decide", label: "Record decision" }]}
                noteLabel="Decision (the student will see this)"
                ok="Decision recorded."
                onDone={done}
                build={(_c, n) => ({ decision: n })}
              />
            ))}
        </>
      );
    }}
  />
);

const Late = () => (
  <Queue
    path="/registry-assignments/late-requests"
    title="Late-work requests"
    empty="No late-work requests."
    filter={[
      { id: "pending", label: "Waiting" },
      { id: "approved", label: "Approved" },
      { id: "refused", label: "Refused" },
    ]}
    skip={["assignmentId", "studentUserId", "decidedById"]}
    actions={(r, done, open, toggle) => {
      const id = String(r.id);
      if (closed(r.status)) return null;
      return (
        <>
          <Toggle id={id} open={open} toggle={toggle} />
          {open === id && (
            <Decision
              path={`/registry-assignments/late-requests/${id}/decide`}
              choices={[
                { id: "yes", label: "Accept the late work" },
                { id: "no", label: "Refuse" },
              ]}
              noteLabel="Reason (optional)"
              noteRequired={false}
              ok="Decision recorded."
              onDone={done}
              build={(c, n) => ({ approve: c === "yes", ...(n ? { note: n } : {}) })}
            />
          )}
        </>
      );
    }}
  />
);

function Care() {
  const services = useGet<unknown>("/wellbeing/referral-services");
  return (
    <>
      <Queue
        path="/wellbeing/counselling"
        title="Counselling requests"
        empty="No counselling requests."
        skip={["studentId"]}
        actions={(r, done, open, toggle) => {
          const id = String(r.id);
          if (closed(r.status)) return null;
          return (
            <>
              <Toggle id={id} open={open} toggle={toggle} label="Update" />
              {open === id && (
                <Decision
                  path={`/wellbeing/counselling/${id}`}
                  method="PATCH"
                  choices={[
                    { id: "scheduled", label: "Schedule a session" },
                    { id: "completed", label: "Mark completed" },
                    { id: "referred", label: "Refer on" },
                  ]}
                  noteLabel="Note (optional)"
                  noteRequired={false}
                  ok="Updated."
                  onDone={done}
                  extra={(c, x, set) =>
                    c === "scheduled" ? (
                      <Row label="When">
                        {(i) => (
                          <input
                            id={i}
                            type="datetime-local"
                            required
                            className="input w-full"
                            value={x.at ?? ""}
                            onChange={(e) => set("at", e.target.value)}
                          />
                        )}
                      </Row>
                    ) : c === "referred" ? (
                      <Pick
                        label="Refer to"
                        required
                        value={x.to ?? ""}
                        onChange={(v) => set("to", v)}
                        options={toOpts(services.data).map((o) => ({ id: o.id, label: o.id }))}
                      />
                    ) : null
                  }
                  build={(c, n, x) => ({
                    status: c,
                    ...(c === "scheduled" && x.at ? { scheduledAt: localToIso(x.at) } : {}),
                    ...(c === "referred" && x.to ? { referredTo: x.to } : {}),
                    ...(n ? { note: n } : {}),
                  })}
                />
              )}
            </>
          );
        }}
      />
      <Queue
        path="/wellbeing/accommodations"
        title="Adjustment requests"
        empty="No adjustment requests."
        skip={["studentId"]}
        actions={(r, done, open, toggle) => {
          const id = String(r.id);
          if (closed(r.status)) return null;
          return (
            <>
              <Toggle id={id} open={open} toggle={toggle} />
              {open === id && (
                <Decision
                  path={`/wellbeing/accommodations/${id}`}
                  method="PATCH"
                  choices={[
                    { id: "approved", label: "Approve" },
                    { id: "in_place", label: "Approved and already in place" },
                    { id: "denied", label: "Deny" },
                  ]}
                  noteLabel="Note (the student will see this)"
                  noteRequired={false}
                  ok="Decision recorded."
                  onDone={done}
                  build={(c, n) => ({ status: c, ...(n ? { note: n } : {}) })}
                />
              )}
            </>
          );
        }}
      />
    </>
  );
}

const Referrals = () => (
  <Queue
    path="/registry-trn/referrals/queue"
    title="Trainer referrals"
    empty="No referrals waiting."
    skip={["trainerId", "referrerId", "studentId", "courseId"]}
    actions={(r, done, open, toggle) => {
      const id = String(r.id);
      const s = String(r.status);
      if (s === "closed") return null;
      const next =
        s === "open"
          ? ["acknowledged", "in_progress", "closed"]
          : s === "acknowledged"
            ? ["in_progress", "closed"]
            : ["closed"];
      return (
        <>
          <Toggle id={id} open={open} toggle={toggle} label="Update" />
          {open === id && (
            <Decision
              path={`/registry-trn/referrals/${id}`}
              method="PUT"
              choices={OPTS(next)}
              noteLabel="Outcome or note (needed when closing)"
              noteRequired={false}
              ok="Updated."
              onDone={done}
              build={(c, n) => ({ status: c, ...(n ? { outcome: n } : {}) })}
            />
          )}
        </>
      );
    }}
  />
);

function Alt() {
  const kinds = useGet<unknown>("/registry-int46/proctoring-alternative-kinds");
  return (
    <Queue
      path="/registry-int46/proctoring-alternatives"
      title="Requests for an alternative to monitoring"
      empty="No requests."
      filter={[
        { id: "requested", label: "Waiting" },
        { id: "approved", label: "Approved" },
        { id: "rejected", label: "Refused" },
      ]}
      skip={["userId", "assessmentId", "deciderId", "accommodationId"]}
      actions={(r, done, open, toggle) => {
        const id = String(r.id);
        if (closed(r.status)) return null;
        return (
          <>
            <Toggle id={id} open={open} toggle={toggle} />
            {open === id && (
              <Decision
                path={`/registry-int46/proctoring-alternatives/${id}/decision`}
                method="PUT"
                choices={[
                  { id: "approved", label: "Approve" },
                  { id: "rejected", label: "Refuse" },
                ]}
                noteLabel="Note (needed when refusing; the student will see it)"
                noteRequired={false}
                ok="Decision recorded."
                onDone={done}
                extra={(c, x, set) =>
                  c === "approved" ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Pick
                        label="Arrangement"
                        required
                        value={x.kind ?? ""}
                        onChange={(v) => set("kind", v)}
                        options={toOpts(kinds.data, "kinds")}
                      />
                      <Row label="Room (optional)">
                        {(i) => (
                          <input
                            id={i}
                            className="input w-full"
                            maxLength={80}
                            value={x.room ?? ""}
                            onChange={(e) => set("room", e.target.value)}
                          />
                        )}
                      </Row>
                      <Row label="Extra minutes (optional)">
                        {(i) => (
                          <input
                            id={i}
                            type="number"
                            min={0}
                            className="input w-full"
                            value={x.min ?? ""}
                            onChange={(e) => set("min", e.target.value)}
                          />
                        )}
                      </Row>
                    </div>
                  ) : null
                }
                build={(c, n, x) => ({
                  decision: c,
                  ...(n ? { note: n } : {}),
                  ...(c === "approved" && x.kind ? { kind: x.kind } : {}),
                  ...(c === "approved" && x.room ? { room: x.room } : {}),
                  ...(c === "approved" && x.min ? { extraMinutes: Number(x.min) } : {}),
                })}
              />
            )}
          </>
        );
      }}
    />
  );
}

export default function StaffCaseworkDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("appeals");
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Casework desk</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        The queues staff act on, in one place. You can only open the queues your role is allowed to
        see; the others show a short message.
      </p>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Casework queues" />
      </div>
      <TabPanel id={tab}>
        {tab === "appeals" && <Appeals />}
        {tab === "late" && <Late />}
        {tab === "attendance" && <AttendanceDisputeDesk />}
        {tab === "care" && <Care />}
        {tab === "referrals" && <Referrals />}
        {tab === "alt" && <Alt />}
      </TabPanel>
      <RelatedTools area="staffCases" />
    </PortalShell>
  );
}
