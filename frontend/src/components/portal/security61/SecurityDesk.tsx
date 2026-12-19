// A61 SEC — the security desk: incidents and weaknesses, assurance (keys, tests, privacy, processors), network defences, and data protection.
import { TabPanel, Tabs } from "../ui51";
import { PortalSection } from "../Primitives";
import { PageHeader, usePersisted } from "../ui57";
import SecAssurance from "./SecAssurance";
import SecData from "./SecData";
import SecIncidents from "./SecIncidents";
import SecNetwork from "./SecNetwork";

const TABS = [
  { id: "incidents", label: "Incidents and weaknesses" },
  { id: "assurance", label: "Assurance and privacy" },
  { id: "network", label: "Defences and alerts" },
  { id: "data", label: "Data protection" },
];

export default function SecurityDesk({ manage }: { manage: boolean }) {
  const [tab, setTab] = usePersisted("a61.security.tab", "incidents");
  return (
    <>
      <PageHeader
        title="Security desk"
        intro="Report and run security incidents, keep the register of weaknesses, prove backups work, assess privacy risk, tune the service's defences, and control how long personal data is kept."
      />
      <div className="mt-4">
        <PortalSection title="Security">
          <Tabs
            tabs={manage ? TABS : TABS.slice(0, 1)}
            value={manage ? tab : "incidents"}
            onChange={setTab}
            label="Security desk sections"
          />
          <TabPanel id={manage ? tab : "incidents"}>
            {(!manage || tab === "incidents") && <SecIncidents manage={manage} />}
            {manage && tab === "assurance" && <SecAssurance />}
            {manage && tab === "network" && <SecNetwork />}
            {manage && tab === "data" && <SecData />}
          </TabPanel>
        </PortalSection>
      </div>
    </>
  );
}
