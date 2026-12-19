// B3 — HR retention (admin).
import PortalShell from "../../components/portal/PortalShell";
import RetentionScreen from "../../components/portal/b3hr/RetentionScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3RetentionPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RetentionScreen />
    </PortalShell>
  );
}
