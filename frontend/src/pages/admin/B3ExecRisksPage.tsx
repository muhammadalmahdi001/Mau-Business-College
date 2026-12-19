// B3 — Risks and incidents (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecRisksScreen from "../../components/portal/b3executive/ExecRisksScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecRisksPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecRisksScreen />
    </PortalShell>
  );
}
