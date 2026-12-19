// ODeL and standards desk: TVC-028 ODeL monitoring and TVC-030 TVETS 05:2023 clause mapping.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import OdelPanel from "./OdelPanel";
import StandardsPanel from "./StandardsPanel";

export default function OdelStandardsDeskScreen() {
  const [tab, setTab] = useState("odel");
  return (
    <div className="space-y-4">
      <PageHeader
        title="ODeL and standards desk"
        intro="Track online and distance learning against targets, and show inspectors clause by clause where the college meets the standard."
      />
      <Tabs
        label="ODeL and standards"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "odel", label: "ODeL monitoring" },
          { id: "standards", label: "Standards mapping" },
        ]}
      />
      <TabPanel id={tab}>{tab === "odel" ? <OdelPanel /> : <StandardsPanel />}</TabPanel>
    </div>
  );
}
