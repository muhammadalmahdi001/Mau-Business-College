// B9 — Inspection desk (managers and regulatory inspectors).
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/InspectionDeskScreen";
import { getRole, useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B9InspectionDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen inspector={getRole() === "REGULATORY_INSPECTOR"} />
    </PortalShell>
  );
}
