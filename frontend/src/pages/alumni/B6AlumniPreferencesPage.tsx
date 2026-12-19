// B6 — Contact preferences (alumni).
import PortalShell from "../../components/portal/PortalShell";
import ContactPreferencesScreen from "../../components/portal/b6pref/ContactPreferencesScreen";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B6AlumniPreferencesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <ContactPreferencesScreen />
    </PortalShell>
  );
}
