// A65 DSH — Dashboards desks. Routes are listed in DshPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { LayoutPanel, RoleDashboardPanel } from "./DshPanels";

function Desk({
  only,
  admin,
  title,
  intro,
}: {
  only?: string[];
  admin?: boolean;
  title: string;
  intro: string;
}) {
  const [tab, setTab] = usePersistedTab("a65-dsh", "view");
  return (
    <div className="space-y-4">
      <PageHeader title={title} intro={intro} />
      <Tabs
        tabs={[
          { id: "view", label: "Dashboard" },
          { id: "layout", label: "Arrange widgets" },
        ]}
        value={tab}
        onChange={setTab}
        label="Dashboard sections"
      />
      <TabPanel id={tab}>
        {tab === "view" && <RoleDashboardPanel only={only} />}
        {tab === "layout" && <LayoutPanel canSetDefault={admin} />}
      </TabPanel>
    </div>
  );
}
export const AdminDashboardsDesk = () => (
  <Desk
    admin
    title="Role dashboards"
    intro="See the dashboard of any role you can access, arrange widgets, and set a role default."
  />
);
export const TrainerDashboardsDesk = () => (
  <Desk
    only={["manager", "assessor", "support"]}
    title="My dashboards"
    intro="Course manager, assessor and learning-support views, and your own layout."
  />
);
export const GuardianDashboardDesk = () => (
  <Desk
    only={["guardian"]}
    title="Learner summary"
    intro="How the learner you support is doing, and your own layout."
  />
);
