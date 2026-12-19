// A61 QBN010-QBN035 — the question bank desk: what the bank tells you, who reviews, bulk in and out, and who has access. Used by trainers and by examination staff.
import { TabPanel, Tabs } from "../ui51";
import { PageHeader, usePersisted } from "../ui57";
import { PortalSection } from "../Primitives";
import { UnitScope } from "../ui61";
import QbAccessCoverage from "./QbAccessCoverage";
import QbImportExport from "./QbImportExport";
import QbInsight from "./QbInsight";
import QbReviews from "./QbReviews";

const TABS = [
  { id: "insight", label: "How the bank is doing" },
  { id: "reviews", label: "Reviews" },
  { id: "bulk", label: "Import, export and bulk edit" },
  { id: "access", label: "Access and coverage" },
];

export default function QuestionBankDesk({ storeKey }: { storeKey: string }) {
  const [tab, setTab] = usePersisted(`a61.${storeKey}.qbank.tab`, "insight");
  const [unit, setUnit] = usePersisted(`a61.${storeKey}.qbank.unit`, "");
  const [assessment, setAssessment] = usePersisted(`a61.${storeKey}.qbank.assessment`, "");
  return (
    <>
      <PageHeader
        title="Question bank desk"
        intro="Find the questions that are overused, too easy to guess, or near-copies; send questions for review; move them in and out in bulk; and decide who may use the bank."
      />
      <div className="mt-4">
        <PortalSection title="Question bank">
          <UnitScope
            value={unit}
            onChange={setUnit}
            note="Everything below is about this unit's bank."
          >
            {(unitId) => (
              <>
                <Tabs tabs={TABS} value={tab} onChange={setTab} label="Question bank sections" />
                <TabPanel id={tab}>
                  {tab === "insight" && <QbInsight unitId={unitId} />}
                  {tab === "reviews" && <QbReviews unitId={unitId} />}
                  {tab === "bulk" && <QbImportExport unitId={unitId} />}
                  {tab === "access" && (
                    <QbAccessCoverage
                      unitId={unitId}
                      assessmentId={assessment}
                      setAssessmentId={setAssessment}
                    />
                  )}
                </TabPanel>
              </>
            )}
          </UnitScope>
        </PortalSection>
      </div>
    </>
  );
}
