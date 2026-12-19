import PortalShell from "../../components/portal/PortalShell";
import AcademicCalendarPanel from "../../components/AcademicCalendarPanel";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

// LMS006 — trainers see the same institutional dates (terms, exam periods, registration windows) as everyone else.
export default function TrainerCalendar() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Academic calendar</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Institution-wide dates published by the registry.
      </p>
      <div className="mt-8">
        <AcademicCalendarPanel />
      </div>
    </PortalShell>
  );
}
