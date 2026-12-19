// A65 XEX — desks for the examiner trail (office) and the examiner's own export.
import { PageHeader } from "../ui57";
import { ExaminerExportPanel, ExaminerTrailPanel } from "./XexPanels";

export function ExaminerTrailDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="External examiner activity"
        intro="See what each external examiner has opened, viewed or exported, and every time they were refused."
      />
      <ExaminerTrailPanel />
    </div>
  );
}
export function ExaminerExportDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Export for my review"
        intro="Take the paper, your sample, your discrepancy reports or your report away as a spreadsheet."
      />
      <ExaminerExportPanel />
    </div>
  );
}
