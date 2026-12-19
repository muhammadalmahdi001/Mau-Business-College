// A62 ADM — the LMS administration desk (/registry-adm39).
import PortalShell from "../../components/portal/PortalShell";
import AdministrationDesk from "../../components/portal/admin62/AdministrationDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAdministrationDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdministrationDesk />
    </PortalShell>
  );
}
