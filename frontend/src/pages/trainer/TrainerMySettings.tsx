// A60 — My settings: the trainer portal page for the shared PlatformSettings screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PlatformSettings from "../../components/portal/PlatformSettings";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMySettings() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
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
