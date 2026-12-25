// Admins create the cohorts trainers run live classes for. Routes: GET/POST /sync/live/cohorts, GET .../options, DELETE .../:id.
import { useState } from "react";
import { Loaded, Notice, Row, useAction, useGet } from "../ui51";

const BASE = "/sync/live/cohorts";
type Options = {
  units: { id: string; code: string; title: string }[];
  trainers: { id: string; fullName: string }[];
  students: { id: string; fullName: string; studentNumber: string }[];
};
type Cohort = { id: string; code: string; name: string; unitId: string; trainerId: string; studentIds: string[] };
const field = "w-full min-h-[44px] rounded border border-line bg-white px-2 text-sm";

export default function LiveCohortsPanel() {
  const options = useGet<Options>(`${BASE}/options`);
  const list = useGet<{ cohorts: Cohort[] }>(BASE);
  const act = useAction(list.reload);
  const [name, setName] = useState("");
  const [unitId, setUnit] = useState("");
  const [trainerId, setTrainer] = useState("");
  const [studentIds, setStudents] = useState<string[]>([]);
  const [confirm, setConfirm] = useState("");
  if (options.err) return null; // only Super Admin and ICT Admin may manage cohorts
  const ready = name.trim().length >= 2 && unitId && trainerId;

  const create = async () => {
    const ok = await act.run(BASE, "POST", { name, unitId, trainerId, studentIds }, "Cohort created. It reaches the Live Class at the next sync.");
    if (ok) {
      setName("");
      setStudents([]);
    }
  };

  return (
    <section className="mb-8">
      <h2 className="text-xl font-semibold text-navy">Create a Live Class cohort</h2>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={options}>
        {(o) => (
          <div className="mt-4 max-w-xl space-y-3">
            <Row label="Cohort name">{(id) => <input id={id} className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Row>
            <Row label="Unit">
              {(id) => (
                <select id={id} className={field} value={unitId} onChange={(e) => setUnit(e.target.value)}>
                  <option value="">Choose a unit</option>
                  {o.units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.title}</option>)}
                </select>
              )}
            </Row>
            <Row label="Trainer">
              {(id) => (
                <select id={id} className={field} value={trainerId} onChange={(e) => setTrainer(e.target.value)}>
                  <option value="">Choose a trainer</option>
                  {o.trainers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
                </select>
              )}
            </Row>
            <Row label="Students" hint="Leave empty to include everyone enrolled in the unit.">
              {(id) => (
                <select id={id} multiple size={8} className={field} value={studentIds} onChange={(e) => setStudents(Array.from(e.target.selectedOptions, (x) => x.value))}>
                  {o.students.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.studentNumber})</option>)}
                </select>
              )}
            </Row>
            <button type="button" className="min-h-[44px] rounded bg-navy px-4 text-sm text-white disabled:opacity-50" disabled={!ready || act.busy} onClick={create}>
              Create cohort
            </button>
            {!ready && <p className="text-xs text-ink/60">Enter a name and choose a unit and a trainer.</p>}
          </div>
        )}
      </Loaded>
      <h2 className="mt-8 font-medium">Cohorts you created</h2>
      <Loaded q={list}>
        {(d) =>
          d.cohorts.length === 0 ? (
            <p className="text-sm text-ink/60">None yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {d.cohorts.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    {c.name} <span className="text-ink/60">{c.code} · {options.data?.trainers.find((t) => t.id === c.trainerId)?.fullName ?? "trainer unavailable"}</span>
                  </span>
                  <button
                    type="button"
                    className="min-h-[44px] px-2 text-red-700"
                    onClick={() => {
                      if (confirm !== c.id) return setConfirm(c.id);
                      setConfirm("");
                      void act.run(`${BASE}/${c.id}`, "DELETE", undefined, "Cohort removed.");
                    }}
                  >
                    {confirm === c.id ? "Confirm remove" : "Remove"}
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </section>
  );
}
