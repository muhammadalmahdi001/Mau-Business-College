// B4 — Retention exceptions (admin).
import PortalShell from "../../components/portal/PortalShell";
import RetentionExceptionsScreen from "../../components/portal/b4dpr/RetentionExceptionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4RetentionExceptionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RetentionExceptionsScreen />
    </PortalShell>
  );
}
