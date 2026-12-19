// B2 workflow desk — landing page: where to go, with live counts. Routes called: GET /workflows/instances/mine-to-act,
// GET /workflows/instances/returned-to-me, GET /workflows/overdue
import { Link } from "react-router-dom";
import { useGet } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { PageHeader } from "../ui57";

const BASE = "/workflows";

const LINKS: { to: string; title: string; text: string }[] = [
  {
    to: "/admin/workflow-approvals",
    title: "My approvals",
    text: "Decide what is waiting for you, with evidence and history beside it.",
  },
  {
    to: "/admin/workflow-returned",
    title: "Sent back to me",
    text: "Fix and resubmit requests an approver sent back.",
  },
  {
    to: "/admin/workflow-delegations",
    title: "Delegations",
    text: "Hand your approvals to a colleague while you are away.",
  },
  {
    to: "/admin/workflow-designer",
    title: "Workflow designer",
    text: "Stages, named approvers, amounts, evidence, deadlines.",
  },
  {
    to: "/admin/approval-thresholds",
    title: "Approval thresholds",
    text: "Which amounts need which approvers, with a live route preview.",
  },
  {
    to: "/admin/workflow-versions",
    title: "Versions",
    text: "Version history and what changed between versions.",
  },
  {
    to: "/admin/workflow-overdue",
    title: "Overdue and escalations",
    text: "Late approvals, due-soon list, escalations and the sweep.",
  },
  {
    to: "/admin/workflow-case",
    title: "Request cases",
    text: "Find any request, verify its history, cancel or reverse.",
  },
  {
    to: "/admin/workflow-performance",
    title: "Approval performance",
    text: "How long approvals take, where they stall and who carries the load.",
  },
];

export default function WorkflowHubScreen() {
  const waiting = useGet<unknown[]>(`${BASE}/instances/mine-to-act`);
  const returned = useGet<unknown[]>(`${BASE}/instances/returned-to-me`);
  const overdue = useGet<{ overdue: unknown[]; dueSoon: unknown[] }>(`${BASE}/overdue`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Workflow desk"
        intro="Approvals, delegation, thresholds, deadlines and the full record of every decision."
      />
      <FigureRow>
        <Figure
          label="Waiting for you"
          value={waiting.data?.length ?? "…"}
          tone={(waiting.data?.length ?? 0) > 0 ? "warn" : "ok"}
        />
        <Figure
          label="Sent back to you"
          value={returned.data?.length ?? "…"}
          tone={(returned.data?.length ?? 0) > 0 ? "warn" : "ok"}
        />
        <Figure
          label="Overdue across the college"
          value={overdue.data ? overdue.data.overdue.length : "—"}
          hint={overdue.err ? "Visible to administrators, QA and auditors" : undefined}
          tone={(overdue.data?.overdue.length ?? 0) > 0 ? "danger" : "ok"}
        />
      </FigureRow>
      <ul className="grid gap-3 sm:grid-cols-2">
        {LINKS.map((l) => (
          <li key={l.to}>
            <Link
              to={l.to}
              className="block min-h-[44px] border border-line bg-white p-4 hover:border-navy"
            >
              <span className="block font-medium text-navy">{l.title}</span>
              <span className="block text-sm text-ink/70">{l.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
