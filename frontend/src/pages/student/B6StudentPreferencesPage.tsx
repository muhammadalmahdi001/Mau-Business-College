// B6 — Contact preferences (student).
import PortalShell from "../../components/portal/PortalShell";
import ContactPreferencesScreen from "../../components/portal/b6pref/ContactPreferencesScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B6StudentPreferencesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <ContactPreferencesScreen />
    </PortalShell>
  );
}
