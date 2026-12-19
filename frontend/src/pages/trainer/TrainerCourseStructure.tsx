// A60 LMS007 — the trainer's course outline: modules and lessons in order, a health check, and moves.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PlatformStructure from "../../components/portal/platform/PlatformStructure";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCourseStructure() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Course outline"
        intro="See a course as modules and lessons, spot gaps such as empty modules or lessons still in draft, and put things in the right order."
      />
      <div className="mt-4">
        <PortalSection title="Outline">
          <PlatformStructure source="trainer" />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
