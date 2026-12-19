// B5 — Command injection review (admin).
import PortalShell from "../../components/portal/PortalShell";
import CommandInjectionScreen from "../../components/portal/b5scr/CommandInjectionScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B5CommandInjectionPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CommandInjectionScreen />
    </PortalShell>
  );
}
