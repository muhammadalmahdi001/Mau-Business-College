// B6 — Correct my details (alumni).
import PortalShell from "../../components/portal/PortalShell";
import AlumniCorrectionsScreen from "../../components/portal/b6alu/AlumniCorrectionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B6AlumniCorrectionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <AlumniCorrectionsScreen />
    </PortalShell>
  );
}
