// A65 LIB — Library Workbench: replaces the generated page library. Routes are listed in the headers of LibResource and LibPolicy.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { ResourceWorkbench } from "./LibResource";
import { CitationStylePanel, OutcomeCoveragePanel, PartnerSignOnPanel } from "./LibPolicy";

const ADMIN = [
  { id: "res", label: "One resource" },
  { id: "outcomes", label: "Outcome coverage" },
  { id: "cite", label: "Reference style" },
  { id: "sso", label: "Partner sign-on" },
];
export function LibraryAdminDesk() {
  const [tab, setTab] = usePersistedTab("a65-lib-admin", "res");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Library workbench"
        intro="Look after one resource at a time, see which learning outcomes have reading behind them, and set how references are written."
      />
      <Tabs tabs={ADMIN} value={tab} onChange={setTab} label="Library sections" />
      <TabPanel id={tab}>
        {tab === "res" && <ResourceWorkbench />}
        {tab === "outcomes" && <OutcomeCoveragePanel />}
        {tab === "cite" && <CitationStylePanel />}
        {tab === "sso" && <PartnerSignOnPanel />}
      </TabPanel>
    </div>
  );
}
const TRAINER = [
  { id: "res", label: "One resource" },
  { id: "outcomes", label: "Outcome coverage" },
  { id: "sso", label: "Partner sign-on" },
];
export function LibraryTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-lib-trainer", "res");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Library workbench"
        intro="Check licences and accessible alternatives for the readings you set, and link readings to learning outcomes."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Library sections" />
      <TabPanel id={tab}>
        {tab === "res" && <ResourceWorkbench />}
        {tab === "outcomes" && <OutcomeCoveragePanel />}
        {tab === "sso" && <PartnerSignOnPanel />}
      </TabPanel>
    </div>
  );
}
