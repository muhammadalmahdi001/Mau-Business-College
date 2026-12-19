// B9 HOD-013 — staff development needs for a department.
// Routes called: GET /registry-b9-desk/needs, /needs/summary; POST /needs, /needs/:id/move; GET /people (staff picker)
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, words } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { StaffPicker } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone, toDayIso } from "./b9ui";

const BASE = "/registry-b9-desk";
type Need = {
  id: string;
  staff: string;
  department: string;
  theme: string;
  detail: string;
  priority: string;
  status: string;
  dueDate: string | null;
  raisedBy: string;
  closeNote: string;
  moves: string[];
};
type Sum = { theme: string; people: number; open: number }[];

function Row({ n, reload }: { n: Need; reload: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setNote("");
    reload();
  });
  const mv = (to: string, ok: string) =>
    void act.run(`${BASE}/needs/${n.id}/move`, "POST", { to, note }, ok);
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">
            {n.theme} — {n.staff}
          </p>
          <p className="text-xs text-ink/65">
            {n.department || "No department"} · {words(n.priority)} priority
            {n.dueDate ? ` · due ${day(n.dueDate)}` : ""} · recorded by {n.raisedBy}
          </p>
        </div>
        <Pill text={words(n.status)} tone={statusTone(n.status)} />
      </div>
      <p className="mt-2 text-sm">{n.detail}</p>
      {n.closeNote && <p className="text-sm text-ink/70">Note: {n.closeNote}</p>}
      {n.moves.length > 0 && (
        <div className="mt-2 space-y-2">
          <TextBox label="Note (required to finish or drop)" value={note} onChange={setNote} />
          <div className="flex flex-wrap gap-2">
            {n.moves.includes("planned") && (
              <ActionButton
                kind="plain"
                onClick={() => mv("planned", "Marked as planned.")}
                busy={act.busy}
              >
                Mark planned
              </ActionButton>
            )}
            {n.moves.includes("done") && (
              <ActionButton
                onClick={() => mv("done", "Marked done.")}
                disabled={note.trim().length < 5}
                why="Add a note first."
                busy={act.busy}
              >
                Mark done
              </ActionButton>
            )}
            {n.moves.includes("dropped") && (
              <ActionButton
                kind="warn"
                onClick={() => mv("dropped", "Dropped.")}
                disabled={note.trim().length < 5}
                why="Say why first."
                busy={act.busy}
              >
                Drop
              </ActionButton>
            )}
          </div>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

export default function NeedsScreen() {
  const [tab, setTab] = useState("list");
  const q = useGet<Need[]>(`${BASE}/needs`);
  const sum = useGet<Sum>(`${BASE}/needs/summary`);
  const [who, setWho] = useState("");
  const [theme, setTheme] = useState("");
  const [detail, setDetail] = useState("");
  const [pr, setPr] = useState("medium");
  const [due, setDue] = useState("");
  const act = useAction(() => {
    setTheme("");
    setDetail("");
    setWho("");
    q.reload();
    sum.reload();
    setTab("list");
  });
  const bad = !who
    ? "Pick the staff member."
    : theme.trim().length < 3
      ? "Name the theme."
      : detail.trim().length < 10
        ? "Describe the need (10+ characters)."
        : "";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Development needs"
        intro="Record what each person in your department needs to learn, plan it, and close it with a note."
      />
      <Tabs
        label="Development needs"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "list", label: "Needs" },
          { id: "themes", label: "By theme" },
          { id: "new", label: "Record a need" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "list" && (
          <Loaded q={q} empty={<Empty>No development needs recorded.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No development needs recorded.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((n) => (
                    <Row
                      key={n.id}
                      n={n}
                      reload={() => {
                        q.reload();
                        sum.reload();
                      }}
                    />
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
        {tab === "themes" && (
          <Loaded q={sum} empty={<Empty>Nothing yet.</Empty>}>
            {(s) =>
              s.length === 0 ? (
                <Empty>Nothing yet.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {s.map((x) => (
                    <li key={x.theme}>
                      <strong>{x.theme}</strong> — {x.people} {x.people === 1 ? "person" : "people"}
                      , {x.open} still open
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
        {tab === "new" && (
          <Card title="Record a development need">
            <div className="space-y-3">
              <StaffPicker
                base={BASE}
                picked={who}
                onPick={(p) => setWho(p.id)}
                label="Who is it for?"
              />
              <TextBox
                label="Theme"
                value={theme}
                onChange={setTheme}
                placeholder="For example: Assessment moderation"
              />
              <TextArea label="What is needed and why" value={detail} onChange={setDetail} />
              <SelectField
                label="Priority"
                value={pr}
                onChange={setPr}
                options={[
                  { id: "low", label: "Low" },
                  { id: "medium", label: "Medium" },
                  { id: "high", label: "High" },
                ]}
              />
              <DateBox label="Due (optional)" value={due} onChange={setDue} />
              <ActionButton
                onClick={() =>
                  void act.run(
                    `${BASE}/needs`,
                    "POST",
                    { staffUserId: who, theme, detail, priority: pr, dueDate: toDayIso(due) },
                    "Need recorded.",
                  )
                }
                disabled={!!bad}
                why={bad}
                busy={act.busy}
              >
                Save
              </ActionButton>
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Card>
        )}
      </TabPanel>
    </div>
  );
}
