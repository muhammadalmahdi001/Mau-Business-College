// A60 CMP016 — the curriculum documents that apply to a learner's programme.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { MyCurriculumDocs } from "../../components/portal/CurriculumDocs";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentCurriculumDocs() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Course documents"
        intro="The syllabus, scheme of work, assessment guide and standards for your programme."
      />
      <div className="mt-4">
        <PortalSection title="Documents">
          <MyCurriculumDocs />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
