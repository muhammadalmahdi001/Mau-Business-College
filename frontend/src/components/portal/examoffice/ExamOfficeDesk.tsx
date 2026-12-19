// A61 EXM, EXO — the exam office: papers, the timetable, people in the room, cases (absences, re-sits, supplementary exams) and marking.
import { TabPanel, Tabs } from "../ui51";
import { PortalSection } from "../Primitives";
import { PageHeader, usePersisted } from "../ui57";
import { AssessmentScope } from "../ui61";
import ExCases from "./ExCases";
import ExMarking from "./ExMarking";
import ExPapers from "./ExPapers";
import ExPeople from "./ExPeople";
import ExSchedule from "./ExSchedule";

const TABS = [
  { id: "schedule", label: "Timetable and eligibility" },
  { id: "papers", label: "Papers and archive" },
  { id: "people", label: "People in the room" },
  { id: "cases", label: "Absences and re-sits" },
  { id: "marking", label: "Sets and marking" },
];

export default function ExamOfficeDesk({ storeKey }: { storeKey: string }) {
  const [tab, setTab] = usePersisted(`a61.${storeKey}.exam-office.tab`, "schedule");
  const [assessment, setAssessment] = usePersisted(`a61.${storeKey}.exam-office.assessment`, "");
  return (
    <>
      <PageHeader
        title="Exam office"
        intro="Run an examination from paper to marks: set the timetable and who may sit, control paper versions, assign invigilators and check identities, deal with absences and re-sits, and share out the marking."
      />
      <div className="mt-4">
        <PortalSection title="Examinations">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Exam office sections" />
          <TabPanel id={tab}>
            {tab === "papers" && (
              <ExPapers assessmentId={assessment} setAssessmentId={setAssessment} />
            )}
            {tab === "schedule" && (
              <AssessmentScope
                value={assessment}
                onChange={setAssessment}
                note="The timetable shows every exam; choose one to work on its sitting."
              >
                {(id) => <ExSchedule assessmentId={id} />}
              </AssessmentScope>
            )}
            {tab === "people" && (
              <AssessmentScope value={assessment} onChange={setAssessment}>
                {(id) => <ExPeople assessmentId={id} />}
              </AssessmentScope>
            )}
            {tab === "cases" && (
              <AssessmentScope value={assessment} onChange={setAssessment}>
                {(id) => <ExCases assessmentId={id} />}
              </AssessmentScope>
            )}
            {tab === "marking" && (
              <AssessmentScope value={assessment} onChange={setAssessment}>
                {(id) => <ExMarking assessmentId={id} />}
              </AssessmentScope>
            )}
          </TabPanel>
        </PortalSection>
      </div>
    </>
  );
}
