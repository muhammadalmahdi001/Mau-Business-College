// A60 LMS004-LMS040 — the platform desk: campuses and terms, course structure, language and wording, maintenance and releases, feature switches and policies, speed, backups and recovery.
// All routes are under /registry-lms38. The server decides who may act; screens only show what a role is allowed to read.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { TabPanel, Tabs } from "../../components/portal/ui51";
import { PageHeader, usePersisted } from "../../components/portal/ui57";
import PlatformCampus from "../../components/portal/platform/PlatformCampus";
import PlatformStructure from "../../components/portal/platform/PlatformStructure";
import PlatformLanguage from "../../components/portal/platform/PlatformLanguage";
import PlatformOps from "../../components/portal/platform/PlatformOps";
import PlatformSwitches from "../../components/portal/platform/PlatformSwitches";
import PlatformResilience from "../../components/portal/platform/PlatformResilience";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const TABS = [
  { id: "campus", label: "Campuses and terms" },
  { id: "structure", label: "Course structure" },
  { id: "language", label: "Language and wording" },
  { id: "ops", label: "Maintenance and releases" },
  { id: "switch", label: "Switches and policies" },
  { id: "safe", label: "Speed, backups and recovery" },
];

export default function AdminPlatformDesk() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a60.platform-desk.tab", "campus");
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Platform desk"
        intro="Run the platform: campuses and terms, course outlines, the college's language and wording, planned maintenance, feature switches, limits, backups and recovery."
      />
      <div className="mt-4">
        <PortalSection title="Platform">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Platform desk sections" />
          <TabPanel id={tab}>
            {tab === "campus" && <PlatformCampus />}
            {tab === "structure" && <PlatformStructure source="admin" />}
            {tab === "language" && <PlatformLanguage />}
            {tab === "ops" && <PlatformOps />}
            {tab === "switch" && <PlatformSwitches />}
            {tab === "safe" && <PlatformResilience />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
