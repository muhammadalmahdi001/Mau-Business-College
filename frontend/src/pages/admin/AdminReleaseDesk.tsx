// A62 REL — the release management desk (/registry-rel41).
import PortalShell from "../../components/portal/PortalShell";
import ReleaseDesk from "../../components/portal/rel62/ReleaseDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminReleaseDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ReleaseDesk />
    </PortalShell>
  );
}
