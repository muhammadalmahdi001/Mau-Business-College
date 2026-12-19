// A60 — My settings: the student portal page for the shared PlatformSettings screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PlatformSettings from "../../components/portal/PlatformSettings";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMySettings() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="My settings"
        intro="Choose how text looks, your language and time zone, and see your campuses, the features switched on for you and the list views you saved."
      />
      <div className="mt-4">
        <PortalSection title="Settings">
          <PlatformSettings />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
