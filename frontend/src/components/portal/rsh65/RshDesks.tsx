// A65 RSH — Research desks (researcher, research office). Routes are listed in RshWork.tsx and RshOffice.tsx headers.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AlertsPanel,
  ConferencePanel,
  GrantsPanel,
  IpPanel,
  LiteraturePanel,
  PublicationsPanel,
} from "./RshWork";
import { ConferenceOfficePanel, GrantDecisionsPanel, MentorshipPanel } from "./RshOffice";

export function ResearcherDesk() {
  const [tab, setTab] = usePersistedTab("a65-rsh", "alerts");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My research"
        intro="What needs attention, your reading, papers, grants and anything you are protecting."
      />
      <Tabs
        tabs={[
          { id: "alerts", label: "Needs attention" },
          { id: "lit", label: "Reading matrix" },
          { id: "pub", label: "Publications" },
          { id: "conf", label: "Conferences" },
          { id: "grant", label: "Grants" },
          { id: "ip", label: "Intellectual property" },
        ]}
        value={tab}
        onChange={setTab}
        label="Research sections"
      />
      <TabPanel id={tab}>
        {tab === "alerts" && <AlertsPanel />}
        {tab === "lit" && <LiteraturePanel />}
        {tab === "pub" && <PublicationsPanel />}
        {tab === "conf" && <ConferencePanel />}
        {tab === "grant" && <GrantsPanel />}
        {tab === "ip" && <IpPanel />}
      </TabPanel>
    </div>
  );
}

export function ResearchOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a65-rsho", "grants");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Research office"
        intro="Decide grants, run the conference list and assign mentors."
      />
      <Tabs
        tabs={[
          { id: "grants", label: "Grant decisions" },
          { id: "conf", label: "Conferences" },
          { id: "mentor", label: "Mentors" },
        ]}
        value={tab}
        onChange={setTab}
        label="Research office sections"
      />
      <TabPanel id={tab}>
        {tab === "grants" && <GrantDecisionsPanel />}
        {tab === "conf" && <ConferenceOfficePanel />}
        {tab === "mentor" && <MentorshipPanel />}
      </TabPanel>
    </div>
  );
}
