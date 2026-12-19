// B2 — Personnel files (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrPersonnelFileScreen from "../../components/portal/b2hr/HrPersonnelFileScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrPersonnelFilePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrPersonnelFileScreen />
    </PortalShell>
  );
}
