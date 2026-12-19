// A61 QA — the quality desk: reviews, change approval, and the quality picture. Trainers see the same desk; quality and office staff also manage deadlines and approval rules.
import { TabPanel, Tabs } from "../ui51";
import { PortalSection } from "../Primitives";
import { PageHeader, usePersisted } from "../ui57";
import QaChanges from "./QaChanges";
import QaQuality from "./QaQuality";
import QaReviews from "./QaReviews";

const TABS = [
  { id: "reviews", label: "Reviews" },
  { id: "changes", label: "Change approval" },
  { id: "quality", label: "Quality picture" },
];

export default function QualityDesk({ storeKey, manage }: { storeKey: string; manage: boolean }) {
  const [tab, setTab] = usePersisted(`a61.${storeKey}.quality.tab`, "reviews");
  return (
    <>
      <PageHeader
        title="Quality desk"
        intro="Review marking guides, rubrics, lessons and policies with a colleague, get changes to units, assessments and courses approved before they happen, and see where quality needs attention."
      />
      <div className="mt-4">
        <PortalSection title="Quality">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Quality desk sections" />
          <TabPanel id={tab}>
            {tab === "reviews" && <QaReviews manage={manage} />}
            {tab === "changes" && <QaChanges manage={manage} />}
            {tab === "quality" && <QaQuality />}
          </TabPanel>
        </PortalSection>
      </div>
    </>
  );
}
