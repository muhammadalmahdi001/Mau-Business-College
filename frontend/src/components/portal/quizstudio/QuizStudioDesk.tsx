// A61 QUIZ004-QUIZ057 — the quiz studio: templates and pools, special question types, the rules around a quiz, and what happened in it.
import { TabPanel, Tabs } from "../ui51";
import { PortalSection } from "../Primitives";
import { PageHeader, usePersisted } from "../ui57";
import { AssessmentScope, UnitScope } from "../ui61";
import QsInsight from "./QsInsight";
import QsQuestionTypes from "./QsQuestionTypes";
import QsRules from "./QsRules";
import QsTemplates from "./QsTemplates";

const TABS = [
  { id: "templates", label: "Templates and pools" },
  { id: "types", label: "Special questions" },
  { id: "rules", label: "Rules for one quiz" },
  { id: "results", label: "What happened" },
];

export default function QuizStudioDesk() {
  const [tab, setTab] = usePersisted("a61.quiz-studio.tab", "templates");
  const [unit, setUnit] = usePersisted("a61.quiz-studio.unit", "");
  const [assessment, setAssessment] = usePersisted("a61.quiz-studio.assessment", "");
  return (
    <>
      <PageHeader
        title="Quiz studio"
        intro="Save quiz settings as templates, build pools to draw from, write drag-and-drop, code and formula questions, set what learners see afterwards, and read how a quiz went."
      />
      <div className="mt-4">
        <PortalSection title="Quiz studio">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Quiz studio sections" />
          <TabPanel id={tab}>
            {(tab === "templates" || tab === "types") && (
              <UnitScope value={unit} onChange={setUnit}>
                {(u) =>
                  tab === "templates" ? <QsTemplates unitId={u} /> : <QsQuestionTypes unitId={u} />
                }
              </UnitScope>
            )}
            {tab === "rules" && (
              <AssessmentScope value={assessment} onChange={setAssessment}>
                {(a) => <QsRules assessmentId={a} />}
              </AssessmentScope>
            )}
            {tab === "results" && (
              <UnitScope
                value={unit}
                onChange={setUnit}
                note="The unit is needed to tag wrong answers."
              >
                {(u) => (
                  <AssessmentScope value={assessment} onChange={setAssessment}>
                    {(a) => <QsInsight assessmentId={a} unitId={u} />}
                  </AssessmentScope>
                )}
              </UnitScope>
            )}
          </TabPanel>
        </PortalSection>
      </div>
    </>
  );
}
