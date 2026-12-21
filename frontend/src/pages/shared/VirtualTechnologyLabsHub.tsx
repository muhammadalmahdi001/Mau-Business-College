import { useState } from "react";
import PortalShell, { type PortalLink } from "../../components/portal/PortalShell";
import { useCurrentUserName } from "../../lib/api";
import {
  launchVirtualLab,
  labAreaTarget,
  VTL_LAB_AREAS,
  type VirtualLabTarget,
} from "../../lib/virtualLab";

type HubRole = "Student portal" | "Trainer portal";

const workspaces: { title: string; detail: string; target: VirtualLabTarget }[] = [
  { title: "Lab library", detail: "Browse all practice areas", target: "library" },
  { title: "AI Lab", detail: "Models and data experiments", target: "ai-console" },
  { title: "Network Lab", detail: "Build and test networks", target: "network-console" },
  { title: "Network projects", detail: "Create, save and reopen projects", target: "network-projects" },
  { title: "Project terminal", detail: "Code workspace (isolated runner required)", target: "terminal" },
  { title: "Lab command terminal", detail: "Run guided lab commands", target: "lab-terminal" },
];

const trainerWorkspaces: typeof workspaces = [
  { title: "Learner project review", detail: "Open and review learner networks", target: "trainer-learners" },
];

export default function VirtualTechnologyLabsHub({
  role,
  links,
}: {
  role: HubRole;
  links: PortalLink[];
}) {
  const userName = useCurrentUserName();
  const [opening, setOpening] = useState<VirtualLabTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const visibleWorkspaces =
    role === "Trainer portal" ? [...workspaces, ...trainerWorkspaces] : workspaces;

  async function open(target: VirtualLabTarget) {
    setOpening(target);
    setError(null);
    const message = await launchVirtualLab(target);
    setError(message);
    setOpening(null);
  }

  return (
    <PortalShell role={role} links={links} userName={userName}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl">Virtual Technology Labs</h1>
        <button
          className="btn-primary min-h-11"
          type="button"
          disabled={opening !== null}
          onClick={() => void open("library")}
        >
          {opening === "library" ? "Opening…" : "Open lab library"}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      <section className="mt-7" aria-labelledby="vtl-workspaces">
        <h2 id="vtl-workspaces" className="mb-3 text-lg font-semibold">
          Workspaces
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visibleWorkspaces.map((item) => (
            <article
              key={item.target}
              className="flex min-h-36 flex-col justify-between rounded-xl border border-line bg-white p-4 shadow-sm"
            >
              <div>
                <h3 className="font-semibold">{item.title}</h3>
                <span className="mt-1 block text-sm text-ink/60">{item.detail}</span>
              </div>
              <button
                className="btn-primary mt-4 min-h-11"
                type="button"
                disabled={opening !== null}
                aria-label={`Open ${item.title}`}
                onClick={() => void open(item.target)}
              >
                {opening === item.target ? "Opening…" : "Open"}
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-7" aria-labelledby="vtl-areas">
        <h2 id="vtl-areas" className="mb-3 text-lg font-semibold">
          Lab areas <span className="text-sm font-normal text-ink/55">{VTL_LAB_AREAS.length}</span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {VTL_LAB_AREAS.map((area) => {
            const target = labAreaTarget(area.code);
            return (
              <article
                key={area.code}
                className="flex min-h-28 items-center justify-between gap-3 rounded-xl border border-line bg-white p-4 shadow-sm"
              >
                <h3 className="font-medium">{area.label}</h3>
                <button
                  className="btn min-h-11 shrink-0"
                  type="button"
                  disabled={opening !== null}
                  aria-label={`Open ${area.label}`}
                  onClick={() => void open(target)}
                >
                  {opening === target ? "Opening…" : "Open"}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </PortalShell>
  );
}
