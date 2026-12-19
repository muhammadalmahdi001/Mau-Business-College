// A59 ONB — the administrator's help centre (see components/portal/HelpHub for the routes it uses).
import PortalShell from "../../components/portal/PortalShell";
import HelpHub from "../../components/portal/HelpHub";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminHelpCentre() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HelpHub
        audience="administrator"
        title="Help centre"
        intro="Your getting-started checklist, the administrator operations guide, answers, fixes, videos and a way to reach the help team."
      />
    </PortalShell>
  );
}
