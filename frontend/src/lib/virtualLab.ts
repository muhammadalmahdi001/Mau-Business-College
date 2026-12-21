import { apiFetch } from "./api";

export const VTL_LAB_AREAS = [
  { code: "AILAB", label: "AI & Data Science" },
  { code: "ATTLAB", label: "Industrial Attachment" },
  { code: "AUTLAB", label: "Automation" },
  { code: "BNKLAB", label: "Banking" },
  { code: "CYBLAB", label: "Cybersecurity" },
  { code: "EVLAB", label: "Evidence & Portfolio" },
  { code: "FSSLAB", label: "Finance & Sales" },
  { code: "GDLAB", label: "Graphic Design" },
  { code: "ICTL", label: "ICT Systems" },
  { code: "INSLAB", label: "Insurance" },
  { code: "IPLAB", label: "Networking" },
  { code: "OFFLAB", label: "Office Administration" },
  { code: "PADLAB", label: "Public Administration" },
  { code: "PTLLAB", label: "Portal Practice" },
  { code: "RMLAB", label: "Records Management" },
  { code: "SDLAB", label: "Software Development" },
  { code: "SIMCORE", label: "Simulation Core" },
  { code: "STATLAB", label: "Statistics" },
] as const;

type VtlLabArea = (typeof VTL_LAB_AREAS)[number]["code"];
export type VirtualLabTarget =
  | "library"
  | "ai-console"
  | "network-console"
  | "network-projects"
  | "trainer-learners"
  | "terminal"
  | "lab-terminal"
  | `lab:${VtlLabArea}`;

export const labAreaTarget = (area: VtlLabArea): VirtualLabTarget => `lab:${area}`;

// Opens the MAU Virtual Labs (Virtual Business Lab + Virtual Technology Lab) in a new tab, signed in to BOTH via one
// short-lived portal-issued assertion (no second password). The assertion travels in the URL fragment, so it is never sent
// to a server in a request line or logged; the labs' home page redeems it once and removes it. Returns an error message,
// or null on success.
export function labsLaunchUrl(
  labUrl: string,
  assertion: string,
  target?: VirtualLabTarget,
): string {
  const fragment = new URLSearchParams({ assertion });
  if (target) fragment.set("target", target);
  return `${labUrl.replace(/\/$/, "")}/platform/#${fragment.toString()}`;
}

export async function launchVirtualLab(target?: VirtualLabTarget): Promise<string | null> {
  let popup: Window | null = null;
  try {
    popup = window.open("about:blank", "_blank");
    if (!popup) return "Allow pop-ups to open Virtual Labs, then try again.";
    popup.opener = null;
    const { assertion, labUrl } = await apiFetch<{ assertion: string; labUrl: string | null }>(
      "/integration/v1/sso/assertion",
      { method: "POST" },
    );
    if (!labUrl) {
      popup.close();
      return "The Virtual Labs address is not configured yet. Ask an administrator.";
    }
    popup.location.replace(labsLaunchUrl(labUrl, assertion, target));
    return null;
  } catch (err) {
    popup?.close();
    return err instanceof Error ? err.message : "Could not open the Virtual Labs.";
  }
}

export type LabResult = {
  id: string;
  outcome: string;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "REVERSED";
  competencyCode: string | null;
  feedback: string | null;
  decidedAt: string;
  reviewNote: string | null;
  reversalReason: string | null;
  supersedesResultId: string | null;
  postedAt: string | null;
  evidenceContentHash: string | null;
  criteria?: { code: string; name?: string; met: boolean; comment?: string }[] | null; // Batch 66 — VBI027
  unit: { code: string; title: string };
  student?: { fullName: string; studentNumber: string };
};

export const statusTone = (s: LabResult["status"]): "ok" | "warn" | "danger" | "neutral" =>
  s === "APPROVED"
    ? "ok"
    : s === "PENDING_APPROVAL"
      ? "warn"
      : s === "REJECTED" || s === "REVERSED"
        ? "danger"
        : "neutral";
export const statusLabel = (s: LabResult["status"]) =>
  ({
    PENDING_APPROVAL: "Awaiting trainer",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    REVERSED: "Reversed",
  })[s];

// Batch 66 — VBI036: one row of the synchronized Lab activity feed.
export type LabActivity = {
  id: string;
  activityType: string;
  summary: string | null;
  occurredAt: string;
  unit: { code: string; title: string } | null;
};
