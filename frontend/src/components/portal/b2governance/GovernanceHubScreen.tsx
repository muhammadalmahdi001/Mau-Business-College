// B2 governance landing page: links to each governance desk, filtered by what the signed-in role may open.
// Routes called: GET /registry-b2-governance/capabilities/mine
import { Link } from "react-router-dom";
import { Loaded, useGet } from "../ui51";
import { Card } from "../ui56";
import { PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
const DESKS: [string, string, string][] = [
  [
    "/admin/governance-dashboard",
    "Governance dashboard",
    "Strategy pace, board attendance, conflicts, pack reading and security exceptions at a glance.",
  ],
  [
    "/admin/governance-objectives",
    "Strategic objectives",
    "Targets, owners, progress and the history of every update.",
  ],
  [
    "/admin/governance-committees",
    "Committees and terms",
    "Who sits on each committee and when their term ends.",
  ],
  [
    "/admin/governance-attendance",
    "Meeting attendance",
    "Attendance sheets, quorum and members who keep missing meetings.",
  ],
  [
    "/admin/governance-conflicts",
    "Conflicts of interest",
    "Declare interests and review what others have declared.",
  ],
  [
    "/admin/governance-packs",
    "Board packs",
    "Assemble, publish and withdraw packs; see who opened them.",
  ],
  ["/admin/governance-library", "Board library", "Read the papers published for you."],
  [
    "/admin/governance-capabilities",
    "Principal and Deputy powers",
    "What each office may decide, and the change history.",
  ],
  [
    "/admin/governance-security",
    "Security exceptions",
    "Time-limited exceptions to security controls.",
  ],
  [
    "/admin/governance-record-gate",
    "Record access gate",
    "Who may open personnel, contract and grievance records.",
  ],
];

export default function GovernanceHubScreen() {
  const mine = useGet<{ key: string; label: string; allowed: boolean }[]>(
    `${BASE}/capabilities/mine`,
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Governance desk"
        intro="Everything the board, the Principal and the committees need in one place. Some desks are limited to certain roles; if one does not open, it is not meant for your role."
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {DESKS.map(([to, t, d]) => (
          <Link key={to} to={to} className="block">
            <Card title={t}>
              <p className="text-sm text-ink/80">{d}</p>
            </Card>
          </Link>
        ))}
      </div>
      <Loaded q={mine}>
        {(rows) => (
          <Card title="What your role may decide">
            <ul className="space-y-1 text-sm">
              {rows.map((c) => (
                <li key={c.key}>
                  {c.label}{" "}
                  <ToneBadge text={c.allowed ? "yes" : "no"} tone={c.allowed ? "ok" : "neutral"} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Loaded>
    </div>
  );
}
