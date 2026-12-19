// A63 — Onboarding and Help (admin).
import PortalShell from "../../components/portal/PortalShell";
import { StaffOnboardingDesk } from "../../components/portal/onb63/OnboardingDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminOnboardingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <StaffOnboardingDesk />
    </PortalShell>
  );
}
