// A58 — Account security: the student portal page for the shared SecurityCentre screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import SecurityCentre from "../../components/portal/SecurityCentre";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSecurityCentre() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="Account security"
        intro="Protect your account: verify your e-mail and phone, turn on two-step sign-in, review where you are signed in and choose who can see your profile."
      />
      <div className="mt-4">
        <PortalSection title="Security">
          <SecurityCentre />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
