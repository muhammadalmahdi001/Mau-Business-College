// A58 — Course files: the trainer portal page for the course files screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import CourseFiles from "../../components/portal/CourseFiles";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCourseFiles() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Course files"
        intro="Share your own files into a course for your learners, organise them in folders, and stop sharing when needed."
      />
      <div className="mt-4">
        <PortalSection title="Course files">
          <CourseFiles canShare />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
