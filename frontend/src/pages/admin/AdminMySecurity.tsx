// A58 — My account security: the admin portal page for the shared SecurityCentre screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import SecurityCentre from "../../components/portal/SecurityCentre";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMySecurity() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="My account security"
        intro="Protect your own account: verify your e-mail and phone, turn on two-step sign-in and review your sessions."
      />
      <div className="mt-4">
        <PortalSection title="Security">
          <SecurityCentre />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
