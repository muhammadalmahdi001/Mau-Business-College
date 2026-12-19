// A65 PORT — Portfolio desks. Routes are listed in the header of PortPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  PortfolioArchivesPanel,
  PortfolioFeedbackPanel,
  PortfolioTemplatesPanel,
  PortfolioViewsPanel,
  SharedWithMePanel,
} from "./PortPanels";

export function PortfolioReviewDesk({ role }: { role: "trainer" | "admin" }) {
  const [tab, setTab] = usePersistedTab(`a65-port-${role}`, "fb");
  const tabs =
    role === "trainer"
      ? [
          { id: "fb", label: "Feedback" },
          { id: "assess", label: "Assessor judgement" },
          { id: "tpl", label: "Templates" },
          { id: "shared", label: "Shared with me" },
        ]
      : [
          { id: "views", label: "Who viewed" },
          { id: "tpl", label: "Templates" },
          { id: "assess", label: "Assessor judgement" },
        ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Portfolio review"
        intro="Give feedback on learners’ portfolio items, manage templates and see who has looked at portfolios."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Portfolio sections" />
      <TabPanel id={tab}>
        {tab === "fb" && <PortfolioFeedbackPanel kind="trainer" />}
        {tab === "assess" && <PortfolioFeedbackPanel kind="assessor" />}
        {tab === "tpl" && <PortfolioTemplatesPanel />}
        {tab === "shared" && <SharedWithMePanel />}
        {tab === "views" && <PortfolioViewsPanel staff />}
      </TabPanel>
    </div>
  );
}
export const PortfolioTrainerDesk = () => <PortfolioReviewDesk role="trainer" />;
export const PortfolioAdminDesk = () => <PortfolioReviewDesk role="admin" />;

export function PortfolioCareLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a65-port-student", "views");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My portfolio, safely"
        intro="See who has looked at your portfolio, use a course template, and open or restore archived work."
      />
      <Tabs
        tabs={[
          { id: "views", label: "Who has looked" },
          { id: "tpl", label: "Templates" },
          { id: "arch", label: "Archived portfolios" },
        ]}
        value={tab}
        onChange={setTab}
        label="Portfolio sections"
      />
      <TabPanel id={tab}>
        {tab === "views" && <PortfolioViewsPanel staff={false} />}
        {tab === "tpl" && <PortfolioTemplatesPanel />}
        {tab === "arch" && <PortfolioArchivesPanel />}
      </TabPanel>
    </div>
  );
}
