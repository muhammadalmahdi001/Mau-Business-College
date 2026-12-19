// A60 CMP024 — a learner's competency reassessment requests.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { MyReassessments } from "../../components/portal/ReassessmentPanels";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentReassessments() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Reassessments"
        intro="Ask for another go at a competency and follow your request until it is done."
      />
      <div className="mt-4">
        <PortalSection title="My requests">
          <MyReassessments />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
