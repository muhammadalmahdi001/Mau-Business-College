// A58 — Privacy centre: the student portal page for the shared PrivacyCentre screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PrivacyCentre from "../../components/portal/PrivacyCentre";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentPrivacyDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Privacy centre"
        intro="See what the college collects and why, choose what it may do with your data, share your record with people you trust, and ask for deletion."
      />
      <div className="mt-4">
        <PortalSection title="Your data">
          <PrivacyCentre />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
