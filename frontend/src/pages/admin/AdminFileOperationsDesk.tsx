// A65 — File operations (admin).
import PortalShell from "../../components/portal/PortalShell";
import { FileOperationsDesk } from "../../components/portal/fil65/FilDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminFileOperationsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FileOperationsDesk />
    </PortalShell>
  );
}
