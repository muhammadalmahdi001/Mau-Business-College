// B10 — Employer desk: organisation profile, supervisors and assignments, trainee progress, competency verification, attachment verification.
// Routes called: GET /registry-b10-employer/org, /supervisors, /trainees; POST /org, /supervisors, /supervisors/:id/retire, /placements/:id/supervisor, /logbook/:id/sign-off, /competencies/:id/verify, /placements/:id/verify
import { useEffect, useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card, TwoStep } from "../ui56";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone } from "../b9/b9ui";
import { Stats } from "./b10ui";

const BASE = "/registry-b10-employer";
type Org = {
  name: string;
  sector: string;
  location: string;
  contactEmail: string;
  registrationNo: string;
  website: string;
  contactName: string;
  contactPhone: string;
  address: string;
  about: string;
  updatedAt: string | null;
};
type Sup = {
  id: string;
  name: string;
  email: string;
  phone: string;
  jobTitle: string;
  active: boolean;
  trainees: number;
}[];
type Trainee = {
  placementId: string;
  student: string;
  programme: string;
  status: string;
  start: string;
  end: string;
  supervisor: string;
  supervisorId: string | null;
  totalWeeks: number;
  logbook: {
    submitted: number;
    signedOff: number;
    entries: { id: string; week: number; summary: string; signedOff: boolean }[];
  };
  competencies: {
    id: string;
    name: string;
    level: string;
    verifiedByYou: boolean;
    verifiedByOther: boolean;
  }[];
  verification: { outcome: string; weeks: number; at: string; comment: string } | null;
};

function OrgForm() {
  const q = useGet<Org>(`${BASE}/org`);
  const [f, setF] = useState<Org | null>(null);
  useEffect(() => {
    if (q.data) setF(q.data);
  }, [q.data]);
  const act = useAction(() => q.reload());
  const set = (k: keyof Org) => (v: string) => setF((x) => (x ? { ...x, [k]: v } : x));
  return (
    <Loaded q={q}>
      {() =>
        f && (
          <Card title="Organisation profile">
            <div className="space-y-3">
              <TextBox label="Organisation name" value={f.name} onChange={set("name")} />
              <TextBox label="Sector" value={f.sector} onChange={set("sector")} />
              <TextBox label="Location" value={f.location} onChange={set("location")} />
              <TextBox
                label="Registration number"
                value={f.registrationNo}
                onChange={set("registrationNo")}
              />
              <TextBox
                label="Website"
                value={f.website}
                onChange={set("website")}
                hint="Starts with https://"
              />
              <TextBox label="Contact person" value={f.contactName} onChange={set("contactName")} />
              <TextBox
                label="Contact email"
                value={f.contactEmail}
                onChange={set("contactEmail")}
                type="email"
              />
              <TextBox
                label="Contact phone"
                value={f.contactPhone}
                onChange={set("contactPhone")}
              />
              <TextBox label="Address" value={f.address} onChange={set("address")} />
              <TextArea label="About the organisation" value={f.about} onChange={set("about")} />
              <ActionButton
                onClick={() => void act.run(`${BASE}/org`, "POST", f, "Profile saved.")}
                disabled={f.name.trim().length < 2 || !f.contactEmail.includes("@")}
                why="Enter the name and a contact email."
                busy={act.busy}
              >
                Save profile
              </ActionButton>
              <Notice msg={act.msg} err={act.err} />
              {q.data?.updatedAt && (
                <p className="text-xs text-ink/60">Last saved {day(q.data.updatedAt)}</p>
              )}
            </div>
          </Card>
        )
      }
    </Loaded>
  );
}

function Supervisors({ tr }: { tr: { reload: () => void; data: Trainee[] | null } }) {
  const q = useGet<Sup>(`${BASE}/supervisors`);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [title, setTitle] = useState("");
  const act = useAction(() => {
    setName("");
    setEmail("");
    setPhone("");
    setTitle("");
    q.reload();
    tr.reload();
  });
  const asg = useAction(() => {
    q.reload();
    tr.reload();
  });
  const [pick, setPick] = useState<Record<string, string>>({});
  return (
    <div className="space-y-3">
      <Card title="Add a supervisor">
        <div className="space-y-3">
          <TextBox label="Full name" value={name} onChange={setName} />
          <TextBox label="Email" value={email} onChange={setEmail} type="email" />
          <TextBox label="Phone (optional)" value={phone} onChange={setPhone} />
          <TextBox label="Job title (optional)" value={title} onChange={setTitle} />
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/supervisors`,
                "POST",
                { name, email, phone, jobTitle: title },
                "Supervisor added.",
              )
            }
            disabled={name.trim().length < 3 || !email.includes("@")}
            why="Enter a name and an email."
            busy={act.busy}
          >
            Add supervisor
          </ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      </Card>
      <Loaded q={q}>
        {(s) => (
          <div className="space-y-3">
            <ul className="space-y-1">
              {s
                .filter((x) => x.active)
                .map((x) => (
                  <li
                    key={x.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <strong>{x.name}</strong> · {x.email}
                      {x.jobTitle ? ` · ${x.jobTitle}` : ""} · {x.trainees} trainee
                      {x.trainees === 1 ? "" : "s"}
                    </span>
                    <TwoStep
                      label="Retire"
                      sure="Yes, retire"
                      onYes={() =>
                        void asg.run(
                          `${BASE}/supervisors/${x.id}/retire`,
                          "POST",
                          {},
                          "Supervisor retired.",
                        )
                      }
                    />
                  </li>
                ))}
              {s.filter((x) => x.active).length === 0 && (
                <Empty>No supervisors yet. Add one above.</Empty>
              )}
            </ul>
            <h3 className="text-sm font-semibold">Who supervises each trainee</h3>
            {(tr.data ?? [])
              .filter((t) => ["pending", "active"].includes(t.status))
              .map((t) => (
                <div key={t.placementId} className="border border-line bg-white p-3">
                  <p className="font-medium">
                    {t.student}{" "}
                    <span className="text-xs text-ink/65">
                      ({words(t.status)}, until {day(t.end)})
                    </span>
                  </p>
                  <p className="text-sm">Supervisor: {t.supervisor || "not assigned"}</p>
                  <SelectField
                    label={`Assign a supervisor for ${t.student}`}
                    value={pick[t.placementId] ?? ""}
                    onChange={(v) => setPick((p) => ({ ...p, [t.placementId]: v }))}
                    blank="Choose…"
                    options={s.filter((x) => x.active).map((x) => ({ id: x.id, label: x.name }))}
                  />
                  <ActionButton
                    onClick={() =>
                      void asg.run(
                        `${BASE}/placements/${t.placementId}/supervisor`,
                        "POST",
                        { supervisorId: pick[t.placementId] },
                        "Supervisor assigned.",
                      )
                    }
                    disabled={!pick[t.placementId]}
                    why="Choose a supervisor."
                    busy={asg.busy}
                  >
                    Assign
                  </ActionButton>
                </div>
              ))}
            <Notice msg={asg.msg} err={asg.err} />
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Progress({ tr }: { tr: ReturnType<typeof useGet<Trainee[]>> }) {
  const act = useAction(() => tr.reload());
  return (
    <Loaded q={tr} empty={<Empty>No trainees.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No trainees are placed with your organisation.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((t) => (
              <li key={t.placementId} className="border border-line bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{t.student}</p>
                    <p className="text-xs text-ink/65">
                      {t.programme} · {day(t.start)} to {day(t.end)} · supervisor{" "}
                      {t.supervisor || "not assigned"}
                    </p>
                  </div>
                  <Pill text={words(t.status)} tone={statusTone(t.status)} />
                </div>
                <Stats
                  items={[
                    { label: "Weeks logged", value: `${t.logbook.submitted} of ${t.totalWeeks}` },
                    {
                      label: "Weeks signed off",
                      value: `${t.logbook.signedOff} of ${t.logbook.submitted}`,
                      tone: t.logbook.signedOff < t.logbook.submitted ? "warn" : "ok",
                    },
                    { label: "Competencies", value: t.competencies.length },
                  ]}
                />
                <ul className="mt-2 space-y-1 text-sm">
                  {t.logbook.entries.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Week {e.week}: {e.summary}
                      </span>
                      {e.signedOff ? (
                        <Pill text="Signed off" tone="ok" />
                      ) : (
                        <ActionButton
                          kind="plain"
                          onClick={() =>
                            void act.run(
                              `${BASE}/logbook/${e.id}/sign-off`,
                              "POST",
                              {},
                              `Week ${e.week} signed off.`,
                            )
                          }
                          busy={act.busy}
                        >{`Sign off week ${e.week}`}</ActionButton>
                      )}
                    </li>
                  ))}
                </ul>
                <Notice msg={act.msg} err={act.err} />
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function VerifyCompetencies({ tr }: { tr: ReturnType<typeof useGet<Trainee[]>> }) {
  const act = useAction(() => tr.reload());
  return (
    <Loaded q={tr}>
      {(rows) => {
        const items = rows.flatMap((t) =>
          t.competencies.map((c) => ({ ...c, student: t.student, key: t.placementId + c.id })),
        );
        return items.length === 0 ? (
          <Empty>No competency records for your trainees yet.</Empty>
        ) : (
          <ul className="space-y-2">
            {items.map((c) => (
              <li
                key={c.key}
                className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3"
              >
                <span>
                  <strong>{c.name}</strong> — {c.student}{" "}
                  <span className="text-xs text-ink/65">(trainer says: {words(c.level)})</span>
                </span>
                {c.verifiedByYou ? (
                  <Pill text="Verified by you" tone="ok" />
                ) : c.verifiedByOther ? (
                  <Pill text="Verified by another employer" />
                ) : c.level === "developing" ? (
                  <Pill text="Not yet signed off by the trainer" tone="warn" />
                ) : (
                  <ActionButton
                    onClick={() =>
                      void act.run(
                        `${BASE}/competencies/${c.id}/verify`,
                        "POST",
                        {},
                        "Competency verified.",
                      )
                    }
                    busy={act.busy}
                  >{`Verify ${c.name}`}</ActionButton>
                )}
              </li>
            ))}
            <Notice msg={act.msg} err={act.err} />
          </ul>
        );
      }}
    </Loaded>
  );
}

function VerifyForm({ t, reload }: { t: Trainee; reload: () => void }) {
  const [outcome, setOutcome] = useState("verified");
  const [s, setS] = useState(false);
  const [e, setE] = useState(false);
  const [note, setNote] = useState("");
  const act = useAction(reload);
  const bad =
    outcome === "verified"
      ? !s || !e
        ? "Tick both date confirmations."
        : ""
      : note.trim().length < 10
        ? "Say what is wrong (10+ characters)."
        : "";
  return (
    <li className="border border-line bg-white p-3">
      <p className="font-medium">
        {t.student}{" "}
        <span className="text-xs text-ink/65">
          {day(t.start)} to {day(t.end)} · {t.logbook.submitted} logbook weeks
        </span>
      </p>
      {t.verification ? (
        <p className="text-sm">
          <Pill
            text={words(t.verification.outcome)}
            tone={t.verification.outcome === "verified" ? "ok" : "danger"}
          />{" "}
          on {day(t.verification.at)}
          {t.verification.comment ? ` — ${t.verification.comment}` : ""}
        </p>
      ) : ["active", "completed"].includes(t.status) ? (
        <div className="mt-2 space-y-2">
          <SelectField
            label={`Outcome for ${t.student}`}
            value={outcome}
            onChange={setOutcome}
            options={[
              { id: "verified", label: "Verified: the attachment took place as recorded" },
              { id: "disputed", label: "Disputed: something is wrong" },
            ]}
          />
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" checked={s} onChange={(ev) => setS(ev.target.checked)} /> The
            start date is correct
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" checked={e} onChange={(ev) => setE(ev.target.checked)} /> The end
            date is correct
          </label>
          <TextArea label="Comment" value={note} onChange={setNote} rows={2} />
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/placements/${t.placementId}/verify`,
                "POST",
                { outcome, startConfirmed: s, endConfirmed: e, comment: note },
                "Attachment verification sent.",
              )
            }
            disabled={!!bad}
            why={bad}
            busy={act.busy}
          >{`Submit verification for ${t.student}`}</ActionButton>
          <Notice msg={act.msg} err={act.err} />
        </div>
      ) : (
        <p className="text-sm text-ink/70">Not yet eligible ({words(t.status)}).</p>
      )}
    </li>
  );
}

export default function EmployerDeskScreen() {
  const [tab, setTab] = useState("org");
  const tr = useGet<Trainee[]>(`${BASE}/trainees`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Employer desk"
        intro="Your organisation's profile, your supervisors, and the trainees placed with you."
      />
      <Tabs
        label="Employer desk"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "org", label: "Organisation" },
          { id: "sup", label: "Supervisors" },
          { id: "progress", label: "Trainee progress" },
          { id: "competencies", label: "Verify competencies" },
          { id: "attachments", label: "Verify attachments" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "org" && <OrgForm />}
        {tab === "sup" && <Supervisors tr={tr} />}
        {tab === "progress" && <Progress tr={tr} />}
        {tab === "competencies" && <VerifyCompetencies tr={tr} />}
        {tab === "attachments" && (
          <Loaded q={tr}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No placements.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((t) => (
                    <VerifyForm key={t.placementId} t={t} reload={tr.reload} />
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </TabPanel>
    </div>
  );
}
