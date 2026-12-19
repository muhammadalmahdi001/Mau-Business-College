// A65 — Media library (admin).
import PortalShell from "../../components/portal/PortalShell";
import { MediaLibraryDesk } from "../../components/portal/mfk65/MfkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMediaLibraryDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MediaLibraryDesk />
    </PortalShell>
  );
}
