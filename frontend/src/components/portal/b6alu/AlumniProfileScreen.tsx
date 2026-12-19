// B6 ALU-001 alumni profile (alumni portal), with the directory and the "still correct?" prompt.
// Routes called: GET /registry-b6-alu/profile/mine, /directory; PUT /profile/mine; POST /profile/mine/confirm-employment
import { useEffect, useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day } from "../ui51";
import { Card, Check, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, Hint, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-alu";
type Prof = {
  displayName: string;
  graduationYear: number | null;
  programme: string | null;
  employmentStatus: string;
  employerName: string | null;
  jobTitle: string | null;
  industry: string | null;
  location: string | null;
  phone: string | null;
  bio: string | null;
  directoryOptIn: boolean;
  mentorOptIn: boolean;
  firstJobAt: string | null;
  employmentConfirmedAt: string | null;
  stale: boolean;
  pct: number;
  missing: string[];
};
type P = { profile: Prof; statuses: { id: string; label: string }[]; note: string };
const WORKING = ["employed_full", "employed_part", "self_employed"];

export default function AlumniProfileScreen() {
  const q = useGet<P>(`${BASE}/profile/mine`);
  const [tab, setTab] = useState("me");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My alumni profile"
        intro="Keep your details current so the college can reach you and report how graduates are doing. Only what you choose to share appears in the directory."
      />
      <Tabs
        label="Profile"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "me", label: "My details" },
          { id: "dir", label: "Alumni directory" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "me" ? (
          <Loaded q={q}>{(d) => <Form d={d} reload={q.reload} />}</Loaded>
        ) : (
          <Directory />
        )}
      </TabPanel>
    </div>
  );
}
function Form({ d, reload }: { d: P; reload: () => void }) {
  const [p, setP] = useState<Prof>(d.profile);
  const act = useDo(reload);
  const conf = useDo(reload);
  useEffect(() => setP(d.profile), [d]);
  const set = (patch: Partial<Prof>) => setP({ ...p, ...patch });
  const working = WORKING.includes(p.employmentStatus);
  const why =
    p.displayName.trim().length < 2
      ? "Enter your name."
      : working && (!p.employerName?.trim() || !p.jobTitle?.trim())
        ? "Enter who you work for and your job title."
        : p.directoryOptIn && !p.industry?.trim()
          ? "Say which industry you work in to appear in the directory."
          : p.mentorOptIn && !p.directoryOptIn
            ? "To offer mentoring you must appear in the directory."
            : "";
  return (
    <div className="space-y-4">
      {act.view}
      {conf.view}
      <FigureRow>
        <Figure label="Programme" value={d.profile.programme ?? "—"} />
        <Figure label="Graduated" value={d.profile.graduationYear ?? "—"} />
        <Figure
          label="Profile complete"
          value={`${d.profile.pct}%`}
          hint={d.profile.missing.length ? `Missing: ${d.profile.missing.join(", ")}` : undefined}
        />
      </FigureRow>
      {d.profile.stale && d.profile.employmentStatus !== "unknown" && (
        <Banner
          tone="warn"
          title="Are these details still right?"
          action={
            <ActionButton
              kind="plain"
              busy={conf.busy}
              onClick={() =>
                void conf.run(
                  `${BASE}/profile/mine/confirm-employment`,
                  "POST",
                  {},
                  "Thank you for confirming.",
                )
              }
            >
              Yes, still correct
            </ActionButton>
          }
        >
          You last confirmed what you are doing{" "}
          {d.profile.employmentConfirmedAt ? `on ${day(d.profile.employmentConfirmedAt)}` : "never"}
          . We ask once a year.
        </Banner>
      )}
      <Card title="About you">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name"
            value={p.displayName}
            onChange={(v) => set({ displayName: v })}
            max={80}
          />
          <Field
            label="Graduation year"
            type="number"
            value={p.graduationYear?.toString() ?? ""}
            onChange={(v) => set({ graduationYear: v ? Number(v) : null })}
          />
          <Field
            label="Phone"
            value={p.phone ?? ""}
            onChange={(v) => set({ phone: v })}
            hint={d.note}
          />
          <Field
            label="Where you live"
            value={p.location ?? ""}
            onChange={(v) => set({ location: v })}
            max={120}
          />
        </div>
        <Field
          label="Short bio"
          area
          rows={3}
          value={p.bio ?? ""}
          onChange={(v) => set({ bio: v })}
          max={600}
        />
      </Card>
      <Card title="What you are doing now">
        <SelectField
          label="Mainly"
          value={p.employmentStatus}
          options={[{ id: "unknown", label: "Prefer not to say yet" }, ...d.statuses]}
          onChange={(v) => set({ employmentStatus: v })}
        />
        {working && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={p.employmentStatus === "self_employed" ? "Business name" : "Employer"}
              value={p.employerName ?? ""}
              onChange={(v) => set({ employerName: v })}
            />
            <Field
              label="Job title"
              value={p.jobTitle ?? ""}
              onChange={(v) => set({ jobTitle: v })}
            />
            <Field
              label="Industry"
              value={p.industry ?? ""}
              onChange={(v) => set({ industry: v })}
            />
            <DateBox
              label="Date you started your first job or business"
              value={p.firstJobAt?.slice(0, 10) ?? ""}
              onChange={(v) => set({ firstJobAt: v ? `${v}T12:00:00.000Z` : null })}
            />
          </div>
        )}
      </Card>
      <Card title="Directory">
        <Check
          label="Show me in the alumni directory"
          checked={p.directoryOptIn}
          onChange={(v) => set({ directoryOptIn: v, ...(v ? {} : { mentorOptIn: false }) })}
          hint="Name, programme, year, industry, job title, employer and town. Never your phone or email."
        />
        <Check
          label="I can mentor a current student"
          checked={p.mentorOptIn}
          disabled={!p.directoryOptIn}
          onChange={(v) => set({ mentorOptIn: v })}
        />
        {p.directoryOptIn && !working && (
          <Field label="Industry" value={p.industry ?? ""} onChange={(v) => set({ industry: v })} />
        )}
      </Card>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/profile/mine`,
            "PUT",
            {
              displayName: p.displayName,
              graduationYear: p.graduationYear,
              employmentStatus: p.employmentStatus,
              employerName: p.employerName || null,
              jobTitle: p.jobTitle || null,
              industry: p.industry || null,
              location: p.location || null,
              phone: p.phone || null,
              bio: p.bio || null,
              directoryOptIn: p.directoryOptIn,
              mentorOptIn: p.mentorOptIn,
              firstJobAt: p.firstJobAt,
            },
            "Profile saved.",
          )
        }
      >
        Save profile
      </ActionButton>
    </div>
  );
}
function Directory() {
  const [year, setYear] = useState("");
  const [ind, setInd] = useState("");
  const [mentors, setMentors] = useState(false);
  const q = useGet<{
    items: {
      name: string;
      graduationYear: number | null;
      programme: string | null;
      industry: string | null;
      jobTitle: string | null;
      employer: string | null;
      location: string | null;
      mentor: boolean;
    }[];
  }>(
    `${BASE}/directory?${new URLSearchParams({ ...(year ? { year } : {}), ...(ind ? { industry: ind } : {}), ...(mentors ? { mentors: "1" } : {}) }).toString()}`,
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Graduation year" type="number" value={year} onChange={setYear} />
        <Field label="Industry" value={ind} onChange={setInd} />
        <Check label="Only people offering mentoring" checked={mentors} onChange={setMentors} />
      </div>
      <Loaded q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty>Nobody matches yet. Alumni appear here when they choose to.</Empty>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {d.items.map((a, i) => (
                <li key={i} className="border border-line p-3 text-sm">
                  <p className="font-medium">
                    {a.name}
                    {a.mentor && <span className="ml-2 text-xs text-forest">Mentor</span>}
                  </p>
                  <p className="text-ink/70">
                    {[a.jobTitle, a.employer].filter(Boolean).join(" at ")}
                  </p>
                  <p className="text-xs text-ink/60">
                    {[a.programme, a.graduationYear, a.industry, a.location]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Hint>The directory lists only alumni who chose to appear.</Hint>
    </div>
  );
}
