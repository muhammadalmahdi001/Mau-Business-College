// B2 applicant journey — shared types and small pieces. The only network call here is the dashboard that lists the signed-in applicant's applications.
import { useState, type ReactNode } from "react";
import { Loaded, useGet } from "../ui51";
import { Banner, Empty, Hint } from "../ui57";
import { Chip } from "../ui56";
import { apiFetch } from "../../../lib/api";

export type StepState = "done" | "current" | "todo" | "blocked";
export type Step = { id: string; label: string; state: StepState; note?: string };
export type NextAction = { title: string; detail: string; screen: string };
export type AppCard = {
  id: string;
  refNumber: string;
  programme: string;
  level: string;
  status: string;
  submittedAt: string;
  steps: Step[];
  next: NextAction;
  documents: { missing: number; received: number; accepted: number; needsReplacement: number };
  unreadMessages: number;
  closed: string | null;
};
export type Dash = { applications: AppCard[]; total: number };

export const STATUS_WORDS: Record<string, string> = {
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  ADMITTED: "Admitted",
  REJECTED: "Not successful",
  WAITLISTED: "Waitlisted",
  REGISTERED: "Enrolled",
};
export const statusTone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "ADMITTED" || s === "REGISTERED"
    ? "ok"
    : s === "REJECTED"
      ? "danger"
      : s === "WAITLISTED"
        ? "warn"
        : "neutral";

export const INTAKE_WORDS = (key: string) => {
  const [y, m] = key.split("-");
  return `${({ JAN: "January", MAY: "May", SEP: "September" } as Record<string, string>)[m] ?? m} ${y} intake`;
};

/** Picks which of the applicant's applications a screen is about. Most applicants have one, so the choice only shows when there are several. */
export function WithApplication({
  children,
}: {
  children: (app: AppCard, reload: () => void) => ReactNode;
}) {
  const dash = useGet<Dash>("/registry-b2-applicant/me/dashboard");
  const [pick, setPick] = useState("");
  return (
    <Loaded q={dash} empty={<Empty>You have no application yet.</Empty>}>
      {(d) => {
        if (d.applications.length === 0)
          return <Empty>You have no application yet. Apply from the Admissions page.</Empty>;
        const current = d.applications.find((a) => a.id === pick) ?? d.applications[0];
        return (
          <div className="space-y-4">
            {d.applications.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Choose an application">
                {d.applications.map((a) => (
                  <Chip key={a.id} on={a.id === current.id} onClick={() => setPick(a.id)}>
                    {a.refNumber} · {a.programme}
                  </Chip>
                ))}
              </div>
            )}
            <Hint>
              {current.programme} · reference {current.refNumber} ·{" "}
              {STATUS_WORDS[current.status] ?? current.status}
            </Hint>
            {current.closed && (
              <Banner tone="warn" title="This application is closed">
                Nothing more can be changed on it. You can still read your messages.
              </Banner>
            )}
            {children(current, dash.reload)}
          </div>
        );
      }}
    </Loaded>
  );
}

export async function postJson(path: string, method: string, body?: unknown) {
  return apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

export type Applicant = {
  id: string;
  refNumber: string;
  fullName: string;
  status: string;
  programme: string;
};
