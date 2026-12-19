// B6 — Surveys (alumni).
import PortalShell from "../../components/portal/PortalShell";
import SurveyTaker from "../../components/portal/b6srv/SurveyTaker";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B6AlumniSurveysPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <SurveyTaker />
    </PortalShell>
  );
}
