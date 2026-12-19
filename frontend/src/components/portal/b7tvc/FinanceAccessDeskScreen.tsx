// Finance access desk (TVC-033). Routes called: GET /registry-b7-tvc/access-policy, /access-policy/students; POST /access-policy, /access-policy/:id/edit|submit|decide|retire, /access-policy/simulate
import { useState } from "react";
import { Tabs, TabPanel, Loaded, useGet, day } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader } from "../ui57";
import { ActionButton, DateBox, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, Ticks, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-tvc";
type Pol = {
  id: string;
  name: string;
  scope: string;
  scopeLabel: string;
  activities: string[];
  minPaidPercent: number;
  graceDays: number;
  allowPlan: boolean;
  allowSponsored: boolean;
  action: string;
  priority: number;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  author: string;
  authorId: string;
  approvedBy: string | null;
  conflicts: string[];
};
type Board = {
  activities: { id: string; label: string }[];
  actions: { id: string; label: string }[];
  scopes: { id: string; label: string }[];
  programmes: { id: string; label: string }[];
  courses: { id: string; label: string }[];
  canWrite: boolean;
  canApprove: boolean;
  items: Pol[];
};
type Sim = {
  items: { activity: string; label: string; outcome: string; reason: string }[];
  paidPercent: number;
  hasPlan: boolean;
  hasHold: boolean;
};
const OUTCOME: Record<string, string> = {
  allow: "Allowed",
  warn: "Allowed with a warning",
  read_only: "Read only",
  block: "Blocked",
};

export default function FinanceAccessDeskScreen() {
  const [tab, setTab] = useState("policies");
  const q = useGet<Board>(`${BASE}/access-policy`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Finance access desk"
        intro="Decide what happens to learners who have not paid, in writing, with approval, and test it on a real learner before it applies."
      />
      <Tabs
        label="Finance access"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "policies", label: "Policies" },
          { id: "simulate", label: "Test on a learner" },
        ]}
      />
      <Loaded q={q}>
        {(d) => (
          <TabPanel id={tab}>
            {tab === "policies" ? <Policies d={d} reload={q.reload} /> : <Simulate d={d} />}
          </TabPanel>
        )}
      </Loaded>
    </div>
  );
}

function Policies({ d, reload }: { d: Board; reload: () => void }) {
  const [adding, setAdding] = useState<Pol | "new" | null>(null);
  const [filter, setFilter] = useState("live");
  const act = useDo(reload);
  const list = d.items.filter((p) =>
    filter === "all"
      ? true
      : filter === "live"
        ? ["active", "pending", "draft"].includes(p.status)
        : p.status === filter,
  );
  const count = (s: string) => d.items.filter((p) => p.status === s).length;
  return (
    <div className="space-y-4">
      {act.view}
      <Banner tone="neutral" title="Not wired into lesson access yet">
        Policies are written, approved and tested here. A learner can already see their own result,
        but the learning platform does not yet block anything automatically. Nothing changes for
        learners because of a policy until that link is switched on.
      </Banner>
      <FigureRow>
        <Figure label="In force" value={count("active")} />
        <Figure
          label="Waiting for approval"
          value={count("pending")}
          tone={count("pending") ? "warn" : undefined}
        />
        <Figure label="Drafts" value={count("draft")} />
      </FigureRow>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "live", label: "Drafts, waiting and in force" },
            { id: "active", label: "In force" },
            { id: "retired", label: "Retired" },
            { id: "rejected", label: "Turned down" },
            { id: "all", label: "All" },
          ]}
        />
        {d.canWrite && (
          <ActionButton
            kind={adding ? "plain" : "primary"}
            onClick={() => setAdding(adding ? null : "new")}
          >
            {adding ? "Close" : "Write a policy"}
          </ActionButton>
        )}
      </div>
      {adding && (
        <PolicyForm
          d={d}
          existing={adding === "new" ? null : adding}
          done={() => {
            setAdding(null);
            reload();
          }}
        />
      )}
      {list.length === 0 && <Empty>No policies in this view.</Empty>}
      {list.map((p) => (
        <Item
          key={p.id}
          title={p.name}
          sub={`${p.scopeLabel} · priority ${p.priority} · from ${day(p.effectiveFrom)}${p.effectiveTo ? ` to ${day(p.effectiveTo)}` : ""} · by ${p.author}`}
          badges={
            <>
              <Status
                s={p.status === "pending" ? "pending" : p.status}
                text={p.status === "pending" ? "Waiting for approval" : p.status}
              />
              {p.conflicts.length > 0 && (
                <Status s="medium" text={`Overlaps ${p.conflicts.length} other`} />
              )}
            </>
          }
          actions={
            <>
              {d.canWrite && p.status === "draft" && (
                <>
                  <button
                    type="button"
                    className="min-h-[44px] text-sm underline"
                    onClick={() => setAdding(p)}
                  >
                    Edit
                  </button>
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/access-policy/${p.id}/submit`,
                        "POST",
                        {},
                        "Sent for approval.",
                      )
                    }
                  >
                    Submit for approval
                  </ActionButton>
                </>
              )}
              {d.canApprove && p.status === "pending" && (
                <>
                  <ActionButton
                    busy={act.busy}
                    onClick={() =>
                      void act.run(
                        `${BASE}/access-policy/${p.id}/decide`,
                        "POST",
                        { approve: true, note: "" },
                        "Approved. The policy is in force.",
                      )
                    }
                  >
                    Approve
                  </ActionButton>
                  <ReasonAction
                    label="Turn down"
                    min={10}
                    busy={act.busy}
                    placeholder="Why?"
                    onGo={(note) =>
                      void act.run(
                        `${BASE}/access-policy/${p.id}/decide`,
                        "POST",
                        { approve: false, note },
                        "Turned down.",
                      )
                    }
                  />
                </>
              )}
              {d.canApprove && p.status === "active" && (
                <ActionButton
                  kind="warn"
                  busy={act.busy}
                  onClick={() =>
                    void act.run(`${BASE}/access-policy/${p.id}/retire`, "POST", {}, "Retired.")
                  }
                >
                  Retire
                </ActionButton>
              )}
            </>
          }
        >
          <p>
            {p.action === "block"
              ? "Blocks"
              : p.action === "read_only"
                ? "Makes read-only"
                : "Warns about"}
            : {p.activities.map((a) => d.activities.find((x) => x.id === a)?.label ?? a).join(", ")}
          </p>
          <p className="text-xs text-ink/70">
            When less than {p.minPaidPercent}% is paid after {p.graceDays} grace days.{" "}
            {p.allowPlan ? "Learners on a payment plan in good standing are exempt. " : ""}
            {p.allowSponsored ? "Sponsored learners are exempt." : ""}
          </p>
          {p.conflicts.length > 0 && (
            <p className="text-xs text-amber-800">Overlaps with: {p.conflicts.join("; ")}</p>
          )}
          {p.approvedBy && <p className="text-xs text-ink/60">Approved by {p.approvedBy}</p>}
        </Item>
      ))}
    </div>
  );
}

function PolicyForm({ d, existing, done }: { d: Board; existing: Pol | null; done: () => void }) {
  const act = useDo(done);
  const [f, setF] = useState({
    name: existing?.name ?? "",
    scope: existing?.scope ?? "institution",
    ref: "",
    action: existing?.action ?? "block",
    paid: String(existing?.minPaidPercent ?? 50),
    grace: String(existing?.graceDays ?? 14),
    plan: existing?.allowPlan ?? true,
    sponsored: existing?.allowSponsored ?? true,
    priority: String(existing?.priority ?? 10),
    from: existing ? existing.effectiveFrom.slice(0, 10) : inputDate(1),
    to: existing?.effectiveTo ? existing.effectiveTo.slice(0, 10) : "",
  });
  const [acts, setActs] = useState<string[]>(existing?.activities ?? []);
  const targets = f.scope === "programme" ? d.programmes : f.scope === "course" ? d.courses : [];
  const why = firstProblem([
    [f.name.trim().length < 5, "Name the policy (5+ characters)."],
    [f.scope !== "institution" && !f.ref, "Choose what it applies to."],
    [acts.length === 0, "Tick at least one activity."],
    [
      f.action === "block" && acts.includes("view_content") && Number(f.paid) > 50,
      "Blocking lessons is not allowed above 50% required payment.",
    ],
    [Number(f.paid) < 0 || Number(f.paid) > 100, "Percentage must be 0 to 100."],
    [Number(f.grace) < 0 || Number(f.grace) > 90, "Grace period is 0 to 90 days."],
    [!!f.to && new Date(f.to) <= new Date(f.from), "The end date must be after the start date."],
  ]);
  const body = () => ({
    name: f.name.trim(),
    scope: f.scope,
    scopeRef: f.scope === "institution" ? null : f.ref,
    activities: acts,
    minPaidPercent: Number(f.paid),
    graceDays: Number(f.grace),
    allowPlan: f.plan,
    allowSponsored: f.sponsored,
    action: f.action,
    priority: Number(f.priority),
    effectiveFrom: new Date(`${f.from}T00:00:00`).toISOString(),
    effectiveTo: f.to ? new Date(`${f.to}T00:00:00`).toISOString() : null,
  });
  return (
    <Card title={existing ? "Edit policy" : "New policy"}>
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Policy name"
          value={f.name}
          max={120}
          onChange={(v) => setF({ ...f, name: v })}
        />
        <SelectField
          label="Applies to"
          value={f.scope}
          onChange={(v) => setF({ ...f, scope: v, ref: "" })}
          options={d.scopes}
        />
        {f.scope !== "institution" && (
          <SelectField
            label={f.scope === "course" ? "Course" : "Programme"}
            blank="Choose"
            value={f.ref}
            onChange={(v) => setF({ ...f, ref: v })}
            options={targets}
          />
        )}
        <SelectField
          label="What happens"
          value={f.action}
          onChange={(v) => setF({ ...f, action: v })}
          options={d.actions}
        />
        <NumberBox
          label="Must have paid at least (%)"
          value={f.paid}
          min={0}
          max={100}
          onChange={(v) => setF({ ...f, paid: v })}
        />
        <NumberBox
          label="Grace days after the due date"
          value={f.grace}
          min={0}
          max={90}
          onChange={(v) => setF({ ...f, grace: v })}
        />
        <NumberBox
          label="Priority (higher wins)"
          value={f.priority}
          min={0}
          max={100}
          onChange={(v) => setF({ ...f, priority: v })}
        />
        <DateBox label="Starts" value={f.from} onChange={(v) => setF({ ...f, from: v })} />
        <DateBox label="Ends (optional)" value={f.to} onChange={(v) => setF({ ...f, to: v })} />
      </div>
      <div className="mt-3 space-y-2">
        <Ticks label="Activities affected" options={d.activities} value={acts} onChange={setActs} />
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.plan}
            onChange={(e) => setF({ ...f, plan: e.target.checked })}
          />
          Learners on an approved payment plan in good standing are exempt
        </label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.sponsored}
            onChange={(e) => setF({ ...f, sponsored: e.target.checked })}
          />
          Sponsored learners are exempt
        </label>
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            existing
              ? void act.run(`${BASE}/access-policy/${existing.id}/edit`, "POST", body(), "Saved.")
              : void act.run(`${BASE}/access-policy`, "POST", body(), "Saved as a draft.")
          }
        >
          {existing ? "Save changes" : "Save draft"}
        </ActionButton>
      </div>
    </Card>
  );
}

function Simulate({ d }: { d: Board }) {
  const stu = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/access-policy/students`);
  const [student, setStudent] = useState("");
  const [course, setCourse] = useState("");
  const [res, setRes] = useState<Sim | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true);
    setErr("");
    try {
      setRes(
        await apiFetch<Sim>(`${BASE}/access-policy/simulate`, {
          method: "POST",
          body: JSON.stringify({ studentId: student, courseId: course || null }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <Card title="What would this learner experience?">
        <p className="mb-2 text-xs text-ink/60">
          Uses the policies in force today. Nothing is changed.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Loaded q={stu}>
            {(s) => (
              <SelectField
                label="Learner"
                blank="Choose"
                value={student}
                onChange={setStudent}
                options={asList<{ id: string; label: string }>(s.items)}
              />
            )}
          </Loaded>
          <SelectField
            label="Course (optional)"
            blank="Not in a course"
            value={course}
            onChange={setCourse}
            options={d.courses}
          />
        </div>
        <div className="mt-3">
          <ActionButton
            busy={busy}
            disabled={!student}
            why="Choose a learner."
            onClick={() => void run()}
          >
            Check
          </ActionButton>
        </div>
        {err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {err}
          </p>
        )}
      </Card>
      {res && (
        <Card title="Result">
          <p className="text-sm">
            Paid so far: <strong>{res.paidPercent}%</strong>.{" "}
            {res.hasPlan ? "On a payment plan in good standing. " : ""}
            {res.hasHold ? "Has an account hold." : ""}
          </p>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {res.items.map((i) => (
                <tr key={i.activity} className="border-t border-line align-top">
                  <td className="py-1 pr-2">{i.label}</td>
                  <td className="py-1 pr-2">
                    <Status
                      s={
                        i.outcome === "allow"
                          ? "approved"
                          : i.outcome === "block"
                            ? "rejected"
                            : "due_soon"
                      }
                      text={OUTCOME[i.outcome] ?? i.outcome}
                    />
                  </td>
                  <td className="py-1 text-ink/70">{i.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
