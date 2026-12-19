// B6 — Graduate and programme surveys (admin).
import PortalShell from "../../components/portal/PortalShell";
import SurveyStudioScreen from "../../components/portal/b6srv/SurveyStudioScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B6SurveyStudioPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SurveyStudioScreen />
    </PortalShell>
  );
}
