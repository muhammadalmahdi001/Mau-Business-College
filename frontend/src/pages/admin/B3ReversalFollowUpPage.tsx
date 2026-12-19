// B3 — Reversal follow-up (admin).
import PortalShell from "../../components/portal/PortalShell";
import ReversalFollowUpScreen from "../../components/portal/b3workflow/ReversalFollowUpScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ReversalFollowUpPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ReversalFollowUpScreen />
    </PortalShell>
  );
}
