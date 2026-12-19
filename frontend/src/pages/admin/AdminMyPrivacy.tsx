// A58 — My privacy: the admin portal page for the shared PrivacyCentre screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PrivacyCentre from "../../components/portal/PrivacyCentre";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMyPrivacy() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="My privacy"
        intro="Your own privacy choices, sharing permissions, privacy training and data incidents."
      />
      <div className="mt-4">
        <PortalSection title="Your data">
          <PrivacyCentre />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
