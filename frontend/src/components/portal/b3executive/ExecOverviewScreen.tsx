// B3 executive hub — one count from each executive desk, each linking to its desk.
// Routes called: GET /registry-b3-executive/overview
import { Link } from "react-router-dom";
import { Loaded, useGet } from "../ui51";
import { PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b3-executive";
type Tile = {
  key: string;
  label: string;
  value: number;
  tone: "ok" | "warn" | "danger";
  path: string;
};

export default function ExecOverviewScreen() {
  const q = useGet<Tile[]>(`${BASE}/overview`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Executive overview"
        intro="What needs the Principal's attention today. Each tile opens the desk where it is handled."
      />
      <Loaded q={q}>
        {(rows) => (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((t) => (
              <li key={t.key}>
                <Link
                  to={t.path}
                  className="block min-h-[44px] border border-line bg-white p-4 hover:border-navy focus:outline focus:outline-2 focus:outline-navy"
                >
                  <span className="block text-3xl font-semibold">{t.value}</span>
                  <span className="block text-sm">{t.label}</span>
                  <ToneBadge text={t.value ? "Needs attention" : "Clear"} tone={t.tone} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </div>
  );
}
