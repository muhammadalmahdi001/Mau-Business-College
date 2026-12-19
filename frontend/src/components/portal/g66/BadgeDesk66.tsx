// A66 — Badge desk. Real routes called here (mount /api/badges):
//   GET    /badges            list with how many students hold each one
//   POST   /badges/           create a badge (coordinator, super admin)
//   POST   /badges/award      give a badge to a student
//   DELETE /badges/award      take a badge back (coordinator, super admin)
//   GET    /badges/history    award and revoke history
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { TwoStep } from "../ui56";
import { Field } from "../ui56";
import { PageHeader, Banner, label, num, str, type Rec } from "../ui57";
import { Go, ItemList, Panel } from "../ui59";
import { FormCard } from "../ui60";
import { FindOne, Strip, newestFirst, nameFrom, rowsFrom, useStudentOptions } from "./kit66";

const BASE = "/badges";

type Mode = "coordinator" | "trainer";

function useBadges() {
  const q = useGet<unknown>(`${BASE}`);
  const rows = useMemo(() => rowsFrom(q.data, "badges", "items"), [q.data]);
  return { q, rows };
}

const badgeName = (r: Rec) => nameFrom(r, "name", "title") || "Badge";

function ShelfPanel({ onPick, canCreate }: { onPick?: (id: string) => void; canCreate: boolean }) {
  const { q, rows } = useBadges();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("");
  const act = useAction(q.reload);
  const dup = rows.some((r) => badgeName(r).toLowerCase() === name.trim().toLowerCase());
  const why = !name.trim()
    ? "Give the badge a name."
    : dup
      ? "A badge with this name already exists."
      : "";
  const create = async () => {
    const ok = await act.run(
      `${BASE}/`,
      "POST",
      {
        name: name.trim(),
        description: description.trim() || null,
        iconEmoji: icon.trim() || null,
      },
      "Badge created.",
    );
    if (ok) {
      setName("");
      setDescription("");
      setIcon("");
    }
  };
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <Strip
              items={[
                { k: "Badges", v: rows.length },
                { k: "Awarded in total", v: rows.reduce((n, r) => n + num(r.awardCount), 0) },
                {
                  k: "Never awarded",
                  v: rows.filter((r) => num(r.awardCount) === 0).length,
                  tone: rows.some((r) => num(r.awardCount) === 0) ? "warn" : "neutral",
                },
                {
                  k: "Most held",
                  v: [...rows].sort((a, b) => num(b.awardCount) - num(a.awardCount))[0]
                    ? badgeName([...rows].sort((a, b) => num(b.awardCount) - num(a.awardCount))[0])
                    : "—",
                },
              ]}
            />
            <ItemList
              rows={rows}
              empty="No badges have been made yet."
              title={(r) => `${str(r.iconEmoji) ? `${str(r.iconEmoji)} ` : ""}${badgeName(r)}`}
              meta={(r) => [
                {
                  k: "Held by",
                  v: `${num(r.awardCount)} ${num(r.awardCount) === 1 ? "student" : "students"}`,
                },
                { k: "About", v: str(r.description) },
              ]}
              actions={(r) =>
                onPick ? (
                  <Go quiet onClick={() => onPick(str(r.id))}>
                    Award this badge
                  </Go>
                ) : null
              }
            />
          </>
        )}
      </Loaded>
      {canCreate && (
        <FormCard
          title="Make a new badge"
          note="Badges recognise something a learner did. Keep the name short and the description plain."
          submit="Create badge"
          onSubmit={create}
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!why}
        >
          <Field label="Name" value={name} onChange={setName} max={200} required />
          <Field
            label="What it recognises"
            value={description}
            onChange={setDescription}
            area
            rows={3}
            max={2000}
          />
          <Field
            label="Emoji (optional)"
            value={icon}
            onChange={setIcon}
            max={40}
            hint="One picture shown beside the name."
          />
          {why && <p className="text-xs text-ink/60">Save is off: {why}</p>}
        </FormCard>
      )}
    </div>
  );
}

function AwardPanel({ preset, canRevoke }: { preset: string; canRevoke: boolean }) {
  const { q, rows } = useBadges();
  const students = useStudentOptions();
  const [studentId, setStudentId] = useState("");
  const [badgeId, setBadgeId] = useState(preset);
  const act = useAction(q.reload);
  const why = !studentId ? "Choose a student." : !badgeId ? "Choose a badge." : "";
  const options = rows.map((r) => ({ id: str(r.id), label: badgeName(r) }));
  const chosen = rows.find((r) => str(r.id) === badgeId);
  const give = () =>
    act.run(
      `${BASE}/award`,
      "POST",
      { studentId, badgeId },
      "Badge awarded. The student has been told.",
    );
  const take = () =>
    act.run(`${BASE}/award`, "DELETE", { studentId, badgeId }, "Badge taken back.");
  return (
    <div className="space-y-4">
      <FormCard
        title="Give a badge"
        submit="Award badge"
        onSubmit={give}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <FindOne
          labelText="Student"
          options={students.options}
          value={studentId}
          onChange={setStudentId}
          hint={students.ok ? undefined : "The student list could not be loaded."}
        />
        <label className="block text-sm font-medium" htmlFor="b66-badge">
          Badge
        </label>
        <select
          id="b66-badge"
          className="input w-full"
          value={badgeId}
          onChange={(e) => setBadgeId(e.target.value)}
        >
          <option value="">Choose a badge…</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        {chosen && str(chosen.description) && (
          <p className="text-xs text-ink/70">{str(chosen.description)}</p>
        )}
        {why && <p className="text-xs text-ink/60">Award is off: {why}</p>}
        <p className="text-xs text-ink/60">
          A trainer can only award to a student they teach. Awarding twice does not notify twice.
        </p>
      </FormCard>
      {canRevoke ? (
        <Panel
          title="Take a badge back"
          note="Use this when a badge was given by mistake. Pick the student and badge above first."
        >
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Take this badge back from this student"
              sure="Yes, take it back"
              danger
              disabled={!!why || act.busy}
              onYes={take}
            />
            {why && <span className="text-xs text-ink/60">{why}</span>}
          </div>
        </Panel>
      ) : (
        <Banner tone="neutral" title="Taking a badge back">
          Only a coordinator or administrator can take a badge back. Ask them if one was given by
          mistake.
        </Banner>
      )}
    </div>
  );
}

function HistoryPanel() {
  const q = useGet<unknown>(`${BASE}/history`);
  const rows = useMemo(
    () =>
      newestFirst(rowsFrom(q.data, "history", "items", "awards"), "awardedAt", "createdAt", "at"),
    [q.data],
  );
  return (
    <Loaded q={q}>
      {() => (
        <ItemList
          rows={rows}
          empty="Nothing has been awarded yet."
          title={(r) =>
            `${nameFrom(r, "studentName", "student", "fullName") || "A student"} — ${nameFrom(r, "badgeName", "badge", "name") || "a badge"}`
          }
          status={(r) => str(r.action) || str(r.status)}
          meta={(r) => [
            { k: "When", v: when(str(r.awardedAt) || str(r.createdAt) || str(r.at)) },
            { k: "By", v: nameFrom(r, "awardedByName", "byName", "by") },
            { k: "Note", v: label(str(r.reason)) },
          ]}
        />
      )}
    </Loaded>
  );
}

export function BadgeDesk66({ mode }: { mode: Mode }) {
  const [tab, setTab] = useState(mode === "coordinator" ? "shelf" : "award");
  const [preset, setPreset] = useState("");
  const coordinator = mode === "coordinator";
  return (
    <div className="space-y-4">
      <PageHeader
        title={coordinator ? "Badge studio" : "Award badges"}
        intro={
          coordinator
            ? "Make badges, give them to learners and take back any that were given by mistake."
            : "Recognise a learner you teach with a badge."
        }
      />
      <Tabs
        label="Badge sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "shelf", label: "All badges" },
          { id: "award", label: "Award or take back" },
          { id: "history", label: "History" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "shelf" ? (
          <ShelfPanel
            canCreate={coordinator}
            onPick={(id) => {
              setPreset(id);
              setTab("award");
            }}
          />
        ) : tab === "award" ? (
          <AwardPanel preset={preset} canRevoke={coordinator} />
        ) : (
          <HistoryPanel />
        )}
      </TabPanel>
    </div>
  );
}
