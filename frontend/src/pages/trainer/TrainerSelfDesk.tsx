// A52 — the trainer's self-service desk: my classes and rosters, weekly office hours, one-off consultation slots, and referring a student to support.
// Real routes: /trainer-self (course-options, roster, office-hours) and /registry-trn (referrals, consultations). Students are picked from the class roster, never typed as IDs.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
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
import { OPTS, Pick, Records, asRows, localToIso, type Rec } from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

type Opt = {
  id: string;
  title: string;
  unit?: { code?: string; title?: string } | null;
  assessments?: unknown[];
  assignments?: unknown[];
};
const TABS = [
  { id: "classes", label: "My classes" },
  { id: "hours", label: "Office hours" },
  { id: "slots", label: "Consultation slots" },
  { id: "refer", label: "Refer a student" },
];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const CATS = [
  "literacy_numeracy",
  "attendance_engagement",
  "disability_access",
  "wellbeing",
  "language",
  "study_skills",
  "other",
];

const rosterRows = (d: unknown): Rec[] =>
  asRows(d, "rows").length ? asRows(d, "rows") : asRows(d);
const sid = (r: Rec) => String(r.studentId ?? r.id ?? "");

function Classes({ courses }: { courses: Opt[] }) {
  const [c, setC] = useState("");
  const roster = useGet<unknown>(c ? `/trainer-self/roster/${c}` : null, [c]);
  return (
    <>
      <PortalSection title="Classes I teach">
        {courses.length === 0 ? (
          <p className="text-sm text-ink/70">No classes are assigned to you yet.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {courses.map((x) => (
              <li key={x.id} className="border border-line p-3 text-sm">
                <p className="font-medium">{x.title}</p>
                <p className="text-ink/70">
                  {x.unit ? `${x.unit.code ?? ""} ${x.unit.title ?? ""}`.trim() : "No unit"} ·{" "}
                  {x.assessments?.length ?? 0} assessments · {x.assignments?.length ?? 0}{" "}
                  assignments
                </p>
                <button
                  type="button"
                  className="mt-2 text-navy underline"
                  onClick={() => setC(c === x.id ? "" : x.id)}
                >
                  {c === x.id ? "Hide class list" : "Class list"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PortalSection>
      {c && (
        <PortalSection title="Class list">
          <Loaded q={roster}>
            {(d) => (
              <Records
                rows={rosterRows(d)}
                skip={["userId", "email"]}
                headKeys={["fullName", "name"]}
                empty={<p className="text-sm text-ink/70">No students enrolled.</p>}
              />
            )}
          </Loaded>
        </PortalSection>
      )}
    </>
  );
}

function Hours() {
  const mine = useGet<Rec[]>("/trainer-self/office-hours/mine");
  const act = useAction(mine.reload);
  const [dow, setDow] = useState("1");
  const [from, setFrom] = useState("14:00");
  const [to, setTo] = useState("15:00");
  const [link, setLink] = useState("");
  return (
    <>
      <PortalSection title="Publish a weekly office hour">
        <form
          className="max-w-xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/trainer-self/office-hours",
                "POST",
                { dayOfWeek: Number(dow), startTime: from, endTime: to, ...(link ? { link } : {}) },
                "Office hour published.",
              )
            )
              setLink("");
          }}
        >
          <Pick
            label="Day"
            value={dow}
            onChange={setDow}
            options={DAYS.map((d, i) => ({ id: String(i), label: d }))}
            none="Choose…"
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Row label="From">
              {(id) => (
                <input
                  id={id}
                  type="time"
                  className="input w-full"
                  required
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              )}
            </Row>
            <Row label="To">
              {(id) => (
                <input
                  id={id}
                  type="time"
                  className="input w-full"
                  required
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              )}
            </Row>
          </div>
          <Row
            label="Join link (optional)"
            hint="Must start with https://. A slot is at most 4 hours; slots cannot overlap."
          >
            {(id) => (
              <input
                id={id}
                type="url"
                className="input w-full"
                placeholder="https://"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !from || !to}>
            Publish
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My office hours">
        <Loaded q={mine}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">None published.</p>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={String(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line p-3 text-sm"
                  >
                    <span>
                      <b>{DAYS[Number(r.dayOfWeek)] ?? "Day"}</b> {String(r.startTime)}–
                      {String(r.endTime)}
                      {r.link ? (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="text-navy underline"
                            href={String(r.link)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            join link
                          </a>
                        </>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      className="text-red-800 underline"
                      disabled={act.busy}
                      onClick={async () =>
                        (await confirmAction("Remove this office hour?")) &&
                        void act.run(
                          `/trainer-self/office-hours/${String(r.id)}`,
                          "DELETE",
                          undefined,
                          "Removed.",
                        )
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </PortalSection>
    </>
  );
}

function Slots() {
  const mine = useGet<unknown>("/registry-trn/consultations/slots/mine");
  const act = useAction(mine.reload);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [mode, setMode] = useState("online");
  const [where, setWhere] = useState("");
  return (
    <>
      <PortalSection title="Offer a one-to-one consultation">
        <form
          className="max-w-xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/registry-trn/consultations/slots",
                "POST",
                {
                  startsAt: localToIso(a),
                  endsAt: localToIso(b),
                  mode,
                  ...(where ? { location: where } : {}),
                },
                "Slot published. Students can now book it.",
              )
            ) {
              setA("");
              setB("");
              setWhere("");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Row label="Starts">
              {(id) => (
                <input
                  id={id}
                  type="datetime-local"
                  className="input w-full"
                  required
                  value={a}
                  onChange={(e) => setA(e.target.value)}
                />
              )}
            </Row>
            <Row label="Ends">
              {(id) => (
                <input
                  id={id}
                  type="datetime-local"
                  className="input w-full"
                  required
                  value={b}
                  onChange={(e) => setB(e.target.value)}
                />
              )}
            </Row>
          </div>
          <Pick
            label="How"
            value={mode}
            onChange={setMode}
            options={[
              { id: "online", label: "Online" },
              { id: "in_person", label: "In person" },
              { id: "phone", label: "Phone" },
            ]}
            none="Choose…"
            required
          />
          {mode === "in_person" && (
            <Row label="Where?">
              {(id) => (
                <input
                  id={id}
                  className="input w-full"
                  required
                  maxLength={200}
                  value={where}
                  onChange={(e) => setWhere(e.target.value)}
                />
              )}
            </Row>
          )}
          <p className="text-xs text-ink/60">
            Starts at least an hour from now and within 60 days. Slots cannot overlap.
          </p>
          <Notice msg={act.msg} err={act.err} />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !a || !b}>
            Publish slot
          </button>
        </form>
      </PortalSection>
      <PortalSection title="My slots">
        <Loaded q={mine}>
          {(d) => (
            <Records
              rows={asRows(d, "slots").length ? asRows(d, "slots") : asRows(d)}
              skip={["trainerId"]}
              empty={<p className="text-sm text-ink/70">No slots yet.</p>}
              actions={(r) =>
                String(r.status) === "open" ? (
                  <button
                    type="button"
                    className="text-sm text-red-800 underline"
                    disabled={act.busy}
                    onClick={async () =>
                      (await confirmAction("Withdraw this slot?")) &&
                      void act.run(
                        `/registry-trn/consultations/slots/${String(r.id)}/withdraw`,
                        "POST",
                        undefined,
                        "Slot withdrawn.",
                      )
                    }
                  >
                    Withdraw
                  </button>
                ) : null
              }
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

function Refer({ courses }: { courses: Opt[] }) {
  const [course, setCourse] = useState("");
  const [stu, setStu] = useState("");
  const [cat, setCat] = useState("");
  const [urg, setUrg] = useState("normal");
  const [reason, setReason] = useState("");
  const roster = useGet<unknown>(course ? `/trainer-self/roster/${course}` : null, [course]);
  const mine = useGet<unknown>("/registry-trn/referrals/mine");
  const act = useAction(mine.reload);
  return (
    <>
      <PortalSection title="Refer a student to support">
        <form
          className="max-w-2xl space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                "/registry-trn/referrals",
                "POST",
                { studentId: stu, courseId: course, category: cat, urgency: urg, reason },
                "Referral sent to the support team.",
              )
            ) {
              setReason("");
              setStu("");
              setCat("");
            }
          }}
        >
          <Pick
            label="Class"
            required
            value={course}
            onChange={(v) => {
              setCourse(v);
              setStu("");
            }}
            options={courses.map((c) => ({ id: c.id, label: c.title }))}
          />
          <Pick
            label="Student"
            required
            value={stu}
            onChange={setStu}
            options={
              course
                ? rosterRows(roster.data).map((r) => ({
                    id: sid(r),
                    label: `${String(r.fullName ?? r.name ?? "Student")}${r.studentNumber ? ` · ${String(r.studentNumber)}` : ""}`,
                  }))
                : []
            }
            hint={course ? undefined : "Choose a class first."}
          />
          <Pick
            label="What kind of help?"
            required
            value={cat}
            onChange={setCat}
            options={OPTS(CATS)}
          />
          <Pick
            label="How urgent?"
            value={urg}
            onChange={setUrg}
            options={[
              { id: "normal", label: "Normal" },
              { id: "urgent", label: "Urgent" },
            ]}
            none="Choose…"
          />
          <Row
            label="What have you noticed?"
            hint="Stick to what you saw or were told. Keep it short and respectful."
          >
            {(id) => (
              <textarea
                id={id}
                className="input w-full"
                rows={4}
                required
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <Notice msg={act.msg} err={act.err} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !stu || !cat || !reason.trim()}
          >
            Send referral
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Referrals I have made">
        <Loaded q={mine}>
          {(d) => (
            <Records
              rows={asRows(d)}
              skip={["trainerId", "referrerId"]}
              empty={<p className="text-sm text-ink/70">None yet.</p>}
            />
          )}
        </Loaded>
      </PortalSection>
    </>
  );
}

export default function TrainerSelfDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("classes");
  const opts = useGet<Opt[]>("/trainer-self/course-options");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">My desk</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Your classes, office hours and consultation slots, and referrals to student support.
      </p>
      <div className="mt-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} label="Trainer desk" />
      </div>
      <Loaded q={opts}>
        {(courses) => (
          <TabPanel id={tab}>
            {tab === "classes" && <Classes courses={courses} />}
            {tab === "hours" && <Hours />}
            {tab === "slots" && <Slots />}
            {tab === "refer" && <Refer courses={courses} />}
          </TabPanel>
        )}
      </Loaded>
      <RelatedTools area="trainerDesk" />
    </PortalShell>
  );
}
