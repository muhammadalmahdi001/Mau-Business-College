// B4 — Root-cause analysis (admin).
import PortalShell from "../../components/portal/PortalShell";
import RootCauseScreen from "../../components/portal/b4qa/RootCauseScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4RootCausePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RootCauseScreen />
    </PortalShell>
  );
}
