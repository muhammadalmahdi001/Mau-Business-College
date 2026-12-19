// A58 — Notification settings: the trainer portal page for the shared CommsPreferences screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import CommsPreferences from "../../components/portal/CommsPreferences";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerNotificationSettings() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Notification settings"
        intro="Choose how the college contacts you, set quiet hours, and check that messages reach you."
      />
      <div className="mt-4">
        <PortalSection title="Notifications">
          <CommsPreferences />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
