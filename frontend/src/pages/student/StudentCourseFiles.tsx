// A58 — Course files: the student portal page for the course files screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import CourseFiles from "../../components/portal/CourseFiles";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentCourseFiles() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Course files"
        intro="Open the notes, slides and readings your trainers have shared, folder by folder."
      />
      <div className="mt-4">
        <PortalSection title="Course files">
          <CourseFiles />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
