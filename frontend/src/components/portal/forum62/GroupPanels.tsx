// A62 COL — groups: making them, filling them, linking them to work, tracking contributions, brainstorming and archiving.
// Real routes (under /registry-col44): POST /courses/:id/groups, POST /courses/:id/groups/auto-split, GET /courses/:id/study-groups/suggest-mates, GET /courses/:id/study-groups/health,
// POST /groups/:id/members, DELETE /groups/:id/members/:userId, PUT /groups/:id/members/:userId/role, POST /groups/:id/assignments/:aid/link, POST /courses/:id/workspaces,
// POST /groups/:id/items, PUT /items/:id/assignee, GET /groups/:id/contributions/log, POST /groups/:id/marks, POST /courses/:id/brainstorms, GET|POST /groups/:id/ideas,
// POST /groups/:id/ideas/cluster, POST /groups/:id/archive, POST /groups/:id/restore, GET /courses/:id/archived-groups, POST /groups/sweep-idle.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, TwoStep } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult, whole } from "../ui62";
import { useAssignmentsOf, type GroupRow } from "./scope";

const B = "/registry-col44";

function People({
  label,
  ids,
  onChange,
  max = 60,
}: {
  label: string;
  ids: string[];
  onChange: (v: string[]) => void;
  max?: number;
}) {
  const dir = useDirectory();
  const [pick, setPick] = useState("");
  return (
    <div className="space-y-2">
      <PersonPicker
        labelText={label}
        value={pick}
        onChange={(id) => {
          if (id && !ids.includes(id) && ids.length < max) onChange([...ids, id]);
          setPick("");
        }}
        people={dir.people}
        ok={dir.ok}
        hint={`${ids.length} chosen (up to ${max}).`}
      />
      <ul className="flex flex-wrap gap-2">
        {ids.map((id) => (
          <li key={id} className="border border-line px-2 py-1 text-sm">
            {dir.people.find((p) => p.id === id)?.label ?? id}{" "}
            <button
              type="button"
              className="ml-1 text-red-700"
              aria-label="Remove"
              onClick={() => onChange(ids.filter((x) => x !== id))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GroupSetupPanel({ courseId }: { courseId: string }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [cap, setCap] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [size, setSize] = useState("4");
  const [prefix, setPrefix] = useState("Team");
  const [seed, setSeed] = useState("");
  const [ws, setWs] = useState({ name: "", description: "", assignmentId: "" });
  const [wsIds, setWsIds] = useState<string[]>([]);
  const assignments = useAssignmentsOf(courseId);
  const act = useAction();
  const split = useAction();
  const wsAct = useAction();
  const c = cap.trim() === "" ? undefined : whole(cap);
  const sz = whole(size);
  return (
    <div className="space-y-4">
      <FormCard
        title="Make a group"
        submit="Create the group"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={name.trim().length < 2 || c === null}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/courses/${courseId}/groups`,
              "POST",
              {
                name: name.trim(),
                ...(desc.trim() ? { description: desc.trim() } : {}),
                ...(c ? { maxMembers: c } : {}),
                ...(ids.length ? { memberIds: ids } : {}),
              },
              "Group created.",
            )
          ) {
            setName("");
            setDesc("");
            setIds([]);
            setCap("");
          }
        }}
      >
        <Field label="Name" value={name} onChange={setName} max={80} />
        <Field label="What it is for (optional)" value={desc} onChange={setDesc} max={500} />
        <NumBox label="Most members (optional)" value={cap} onChange={setCap} min={2} />
        <People label="Add members" ids={ids} onChange={setIds} />
      </FormCard>
      <FormCard
        title="Split the class into groups automatically"
        note="Shuffles everyone enrolled into groups of about this size. The same seed gives the same split, so you can repeat it."
        submit="Split into groups"
        busy={split.busy}
        msg={split.msg}
        err={split.err}
        disabled={sz === null || sz < 2 || !prefix.trim()}
        onSubmit={() =>
          split.run(
            `${B}/courses/${courseId}/groups/auto-split`,
            "POST",
            { size: sz, namePrefix: prefix.trim(), ...(seed.trim() ? { seed: seed.trim() } : {}) },
            "Groups created.",
          )
        }
      >
        <div className="flex flex-wrap gap-3">
          <NumBox label="Group size" value={size} onChange={setSize} min={2} />
          <Field
            label="Names start with"
            value={prefix}
            onChange={setPrefix}
            max={40}
            hint="“Team” gives Team 1, Team 2…"
          />
          <Field label="Seed (optional)" value={seed} onChange={setSeed} max={40} />
        </div>
      </FormCard>
      <FormCard
        title="Make a shared workspace"
        note="A board of tasks for a chosen set of people, optionally tied to an assignment."
        submit="Create the workspace"
        busy={wsAct.busy}
        msg={wsAct.msg}
        err={wsAct.err}
        disabled={ws.name.trim().length < 2 || wsIds.length < 2}
        onSubmit={async () => {
          if (
            await wsAct.run(
              `${B}/courses/${courseId}/workspaces`,
              "POST",
              {
                name: ws.name.trim(),
                ...(ws.description.trim() ? { description: ws.description.trim() } : {}),
                memberIds: wsIds,
                ...(ws.assignmentId ? { assignmentId: ws.assignmentId } : {}),
              },
              "Workspace created.",
            )
          ) {
            setWs({ name: "", description: "", assignmentId: "" });
            setWsIds([]);
          }
        }}
      >
        <Field label="Name" value={ws.name} onChange={(v) => setWs({ ...ws, name: v })} max={80} />
        <Field
          label="Description (optional)"
          value={ws.description}
          onChange={(v) => setWs({ ...ws, description: v })}
          max={500}
        />
        <Select
          label="For assignment (optional)"
          value={ws.assignmentId}
          onChange={(v) => setWs({ ...ws, assignmentId: v })}
          options={assignments}
          none="Not tied to an assignment"
        />
        <People label="Add people (at least 2)" ids={wsIds} onChange={setWsIds} />
      </FormCard>
    </div>
  );
}

export function StudyGroupsPanel({ courseId }: { courseId: string }) {
  const mates = useGet<unknown>(`${B}/courses/${courseId}/study-groups/suggest-mates`, [courseId]);
  const health = useGet<unknown>(`${B}/courses/${courseId}/study-groups/health`, [courseId]);
  const m = asArr<Rec>(rec(mates.data).suggestions ?? rec(mates.data).mates ?? mates.data);
  return (
    <div className="space-y-4">
      <Section
        title="People you could study with"
        note="Classmates whose pace and times of study are close to yours."
      >
        <Loaded q={mates}>
          {() => (
            <ItemList
              rows={m}
              empty="No suggestions yet. Study a little more in this course and check again."
              title={(r) => str(r.name ?? r.email)}
              meta={(r) => [
                { k: "Why", v: str(r.reason) },
                {
                  k: "Match",
                  v: r.score !== undefined ? `${Math.round(num(r.score) * 100)}%` : "",
                },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Section title="How study groups are doing">
        <Loaded q={health}>{(d) => <ResultView data={d} caption="Study groups" />}</Loaded>
      </Section>
    </div>
  );
}

/* ---------- one group ---------- */

export function GroupManagePanel({ g, courseId }: { g: GroupRow; courseId: string }) {
  const assignments = useAssignmentsOf(courseId);
  const [add, setAdd] = useState("");
  const [role, setRole] = useState("member");
  const [aid, setAid] = useState("");
  const [mark, setMark] = useState("");
  const [mode, setMode] = useState<"equal" | "weighted">("equal");
  const [item, setItem] = useState({ kind: "task", title: "", body: "", url: "", assigneeId: "" });
  const [why, setWhy] = useState("");
  const [force, setForce] = useState(false);
  const dir = useDirectory();
  const members = asArr<Rec>(g.raw.members);
  const act = useAction();
  const log = useGet<unknown>(`${B}/groups/${g.id}/contributions/log`, [g.id, act.msg]);
  const marks = useResult<unknown>();
  const mk = real(mark);
  const rows = asArr<Rec>(rec(log.data).log ?? rec(log.data).entries ?? log.data);
  const name = (id: string) => dir.people.find((p) => p.id === id)?.label ?? id;
  return (
    <div className="space-y-4">
      <Section title="Members" note="Roles: lead, scribe or member.">
        <ItemList
          rows={members}
          empty="This group has no members yet."
          title={(r) => str(r.name ?? r.email ?? name(str(r.userId)))}
          status={(r) => str(r.role)}
          actions={(r) => (
            <span className="flex flex-wrap gap-3">
              <Select
                label="Role"
                value={str(r.role)}
                onChange={(v) =>
                  void act.run(
                    `${B}/groups/${g.id}/members/${str(r.userId)}/role`,
                    "PUT",
                    { role: v },
                    "Role changed.",
                  )
                }
                options={["lead", "scribe", "member"].map((x) => ({ id: x, label: words(x) }))}
              />
              <TwoStep
                label="Remove"
                danger
                sure="Yes, remove"
                onYes={() =>
                  void act.run(
                    `${B}/groups/${g.id}/members/${str(r.userId)}`,
                    "DELETE",
                    undefined,
                    "Member removed.",
                  )
                }
              />
            </span>
          )}
        />
        <div className="flex flex-wrap items-end gap-3">
          <PersonPicker
            labelText="Add a person"
            value={add}
            onChange={setAdd}
            people={dir.people}
            ok={dir.ok}
          />
          <Select
            label="As"
            value={role}
            onChange={setRole}
            options={["member", "scribe", "lead"].map((x) => ({ id: x, label: words(x) }))}
          />
          <Go
            busy={act.busy}
            disabled={!add}
            onClick={() =>
              void act
                .run(`${B}/groups/${g.id}/members`, "POST", { userId: add, role }, "Member added.")
                .then(() => setAdd(""))
            }
          >
            Add
          </Go>
        </div>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <FormCard
        title="Link this group to an assignment"
        note="After linking, the group sends one answer for everyone."
        submit="Link it"
        busy={act.busy}
        disabled={!aid}
        onSubmit={() =>
          act.run(
            `${B}/groups/${g.id}/assignments/${aid}/link`,
            "POST",
            undefined,
            "Linked to the assignment.",
          )
        }
      >
        <Select
          label="Assignment"
          value={aid}
          onChange={setAid}
          options={assignments}
          none={
            assignments.length ? "Choose an assignment" : "No assignments found (trainers only)"
          }
        />
      </FormCard>
      <FormCard
        title="Add a task to the group's board"
        submit="Add the task"
        busy={act.busy}
        disabled={item.title.trim().length < 2}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/groups/${g.id}/items`,
              "POST",
              {
                kind: item.kind,
                title: item.title.trim(),
                ...(item.body.trim() ? { body: item.body.trim() } : {}),
                ...(item.url.trim() ? { url: item.url.trim() } : {}),
                ...(item.assigneeId ? { assigneeId: item.assigneeId } : {}),
              },
              "Task added.",
            )
          )
            setItem({ ...item, title: "", body: "", url: "" });
        }}
      >
        <Segmented
          name="Kind"
          value={item.kind}
          onChange={(v) => setItem({ ...item, kind: v })}
          options={[
            { id: "task", label: "Task" },
            { id: "note", label: "Note" },
            { id: "link", label: "Link" },
          ]}
        />
        <Field
          label="Title"
          value={item.title}
          onChange={(v) => setItem({ ...item, title: v })}
          max={160}
        />
        <Field
          label="Details (optional)"
          area
          rows={2}
          value={item.body}
          onChange={(v) => setItem({ ...item, body: v })}
          max={4000}
        />
        {item.kind === "link" && (
          <Field
            label="Link"
            value={item.url}
            onChange={(v) => setItem({ ...item, url: v })}
            max={800}
          />
        )}
        <PersonPicker
          labelText="Give it to (optional)"
          value={item.assigneeId}
          onChange={(v) => setItem({ ...item, assigneeId: v })}
          people={dir.people}
          ok={dir.ok}
        />
      </FormCard>
      {asArr<Rec>(g.raw.items).length > 0 && (
        <Section title="Reassign a task">
          <ItemList
            rows={asArr<Rec>(g.raw.items)}
            title={(r) => str(r.title)}
            status={(r) => str(r.status)}
            meta={(r) => [{ k: "Now with", v: r.assigneeId ? name(str(r.assigneeId)) : "nobody" }]}
            actions={(r) => (
              <Select
                label="Give to"
                value={str(r.assigneeId)}
                onChange={(v) =>
                  void act.run(
                    `${B}/items/${str(r.id)}/assignee`,
                    "PUT",
                    { userId: v || null },
                    "Task reassigned.",
                  )
                }
                options={members.map((m) => ({
                  id: str(m.userId),
                  label: str(m.name ?? name(str(m.userId))),
                }))}
                none="Nobody"
              />
            )}
          />
        </Section>
      )}
      <Section title="Who did what" note="Every contribution the system saw, newest first.">
        <Loaded q={log}>
          {() =>
            rows.length ? (
              <AutoTable
                caption="Contributions"
                rows={rows.map((r) => ({ ...r, when: when(str(r.createdAt)) }))}
                only={["when", "name", "kind", "detail"]}
                max={5}
              />
            ) : (
              <p className="text-sm text-ink/60">Nothing has been contributed yet.</p>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Share out a group mark"
        note="Equal gives everyone the group mark. Weighted adjusts each person by how much they contributed."
        submit="Work out the marks"
        busy={marks.busy}
        err={marks.err}
        disabled={mk === null || mk < 0}
        onSubmit={() =>
          void marks.run(`${B}/groups/${g.id}/marks`, "POST", { groupMark: mk, mode })
        }
      >
        <NumBox label="Group mark" value={mark} onChange={setMark} min={0} />
        <Segmented
          name="How to share"
          value={mode}
          onChange={setMode}
          options={[
            { id: "equal", label: "Equally" },
            { id: "weighted", label: "By contribution" },
          ]}
        />
        {marks.data !== null && <ResultView data={marks.data} caption="Marks per person" />}
      </FormCard>
      <FormCard
        title="Archive this group"
        note="Archiving closes the board. A group with work still in progress needs the box below ticked."
        submit="Archive"
        danger
        busy={act.busy}
        disabled={why.trim().length < 5}
        onSubmit={() =>
          act.run(
            `${B}/groups/${g.id}/archive`,
            "POST",
            { reason: why.trim(), force },
            "Group archived.",
          )
        }
      >
        <Field label="Why" value={why} onChange={setWhy} max={300} />
        <Check label="Archive it even if work is still open" checked={force} onChange={setForce} />
      </FormCard>
    </div>
  );
}
export function BrainstormPanel({ g }: { g: GroupRow }) {
  const [grouped, setGrouped] = useState(false);
  const q = useGet<unknown>(`${B}/groups/${g.id}/ideas?grouped=${grouped ? 1 : 0}`, [
    g.id,
    grouped,
  ]);
  const [text, setText] = useState("");
  const act = useAction(q.reload);
  const d = rec(q.data);
  const ideas = asArr<Rec>(d.ideas ?? q.data);
  const clusters = asArr<Rec>(d.clusters ?? d.groups);
  return (
    <div className="space-y-4">
      <FormCard
        title="Add an idea"
        note="One idea at a time, in a short sentence."
        submit="Add"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!text.trim()}
        onSubmit={async () => {
          if (
            await act.run(`${B}/groups/${g.id}/ideas`, "POST", { text: text.trim() }, "Idea added.")
          )
            setText("");
        }}
      >
        <Field label="Idea" value={text} onChange={setText} max={500} hint={`${text.length}/500`} />
      </FormCard>
      <Section
        title="The board"
        action={
          <Segmented
            name="View"
            value={grouped ? "g" : "a"}
            onChange={(v) => setGrouped(v === "g")}
            options={[
              { id: "a", label: "All ideas" },
              { id: "g", label: "Grouped by theme" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() =>
            grouped && clusters.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {clusters.map((c, i) => (
                  <div key={i} className="border border-line bg-white p-3">
                    <p className="font-medium">{str(c.theme ?? c.label ?? `Theme ${i + 1}`)}</p>
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {asArr<Rec>(c.ideas).map((x, j) => (
                        <li key={j}>{str(x.text ?? x)}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : ideas.length ? (
              <ul className="space-y-1 text-sm">
                {ideas.map((i) => (
                  <li key={str(i.id)} className="border border-line bg-white p-2">
                    {str(i.text)}
                    <span className="ml-2 text-xs text-ink/50">{str(i.author)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">No ideas yet.</p>
            )
          }
        </Loaded>
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Group similar ideas together"
            sure="Yes, group them"
            onYes={() =>
              void act.run(
                `${B}/groups/${g.id}/ideas/cluster`,
                "POST",
                undefined,
                "Ideas grouped by theme.",
              )
            }
          />
        </div>
      </Section>
    </div>
  );
}

export function BrainstormStartPanel({ courseId }: { courseId: string }) {
  const [name, setName] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const act = useAction();
  return (
    <FormCard
      title="Open a brainstorm board"
      note="A board where chosen people add ideas, then the system groups similar ones."
      submit="Open the board"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={name.trim().length < 2 || !ids.length}
      onSubmit={async () => {
        if (
          await act.run(
            `${B}/courses/${courseId}/brainstorms`,
            "POST",
            { name: name.trim(), memberIds: ids },
            "Board opened.",
          )
        ) {
          setName("");
          setIds([]);
        }
      }}
    >
      <Field label="Topic of the brainstorm" value={name} onChange={setName} max={80} />
      <People label="Who takes part" ids={ids} onChange={setIds} />
    </FormCard>
  );
}

export function ArchivedGroupsPanel({ courseId, admin }: { courseId: string; admin: boolean }) {
  const q = useGet<unknown>(`${B}/courses/${courseId}/archived-groups`, [courseId]);
  const act = useAction(q.reload);
  const sweep = useAction();
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Section title="Archived groups">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No group is archived."
              title={(r) => str(r.name)}
              meta={(r) => [
                { k: "Archived", v: when(str(r.archivedAt)) },
                { k: "Why", v: str(r.archiveReason ?? r.reason) },
              ]}
              actions={(r) => (
                <TwoStep
                  label="Restore"
                  sure="Yes, restore"
                  onYes={() =>
                    void act.run(
                      `${B}/groups/${str(r.id)}/restore`,
                      "POST",
                      undefined,
                      "Group restored.",
                    )
                  }
                />
              )}
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      {admin && (
        <Section
          title="Tidy idle groups"
          note="Archives groups with no activity for a long time. Administrators only."
        >
          <div className="flex flex-wrap items-center gap-3">
            <TwoStep
              label="Archive idle groups now"
              danger
              sure="Yes, archive them"
              onYes={() =>
                void sweep.run(`${B}/groups/sweep-idle`, "POST", undefined, "Idle groups archived.")
              }
            />
            {sweep.msg && (
              <span role="status" className="text-xs text-forest">
                {sweep.msg}
              </span>
            )}
            {sweep.err && (
              <span role="alert" className="text-xs text-red-700">
                {sweep.err}
              </span>
            )}
          </div>
        </Section>
      )}
      <Stats>
        <Stat label="Archived here" value={rows.length} />
      </Stats>
      <Banner tone="neutral">Restoring a group reopens its board exactly as it was.</Banner>
    </div>
  );
}
