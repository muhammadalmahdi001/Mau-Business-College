// A64 — Appeals Office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AppealsOfficeDesk } from "../../components/portal/apl64/AplDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAppealsOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AppealsOfficeDesk />
    </PortalShell>
  );
}
