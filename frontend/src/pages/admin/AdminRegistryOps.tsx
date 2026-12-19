// A33 cluster 1 — attendance evidence/disputes/reconciliation, certificate approval/withdrawal/correction/sharing, exam registry, temporary access, gradebook snapshots.
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import OpsConsole from "../../components/portal/OpsConsole";
import { useCurrentUserName } from "../../lib/api";
import { qbnOps } from "../../lib/ops-configs/qbn";
import { quizOps } from "../../lib/ops-configs/quiz"; // A34
import { qaOps } from "../../lib/ops-configs/qa"; // A34
import { feedbackStaffOps } from "../../lib/ops-configs/fdb"; // A35
import { communicationsStaffOps } from "../../lib/ops-configs/com"; // A35
import { examinerOfficeOps } from "../../lib/ops-configs/ext"; // A35 EXT
import { dataExportStaffOps } from "../../lib/ops-configs/dex"; // A35 DEX
import { securityOps } from "../../lib/ops-configs/sec"; // A35 SEC
import { fileLibraryOps } from "../../lib/ops-configs/fil"; // A36 FIL
import { securityGovernanceOps } from "../../lib/ops-configs/sec36"; // A36 SEC
import { dataGovernanceOps } from "../../lib/ops-configs/data37"; // A37 DATA
import { iamLifecycleOps } from "../../lib/ops-configs/iam37"; // A37 IAM
import { securityHardeningOps } from "../../lib/ops-configs/sec37"; // A37 SEC
import { supportDeskOps } from "../../lib/ops-configs/sup37"; // A37 SUP
import { platformOps38 } from "../../lib/ops-configs/lms38"; // A38 LMS
import { backupRecovery39Ops } from "../../lib/ops-configs/backupRecovery39"; // A39 BKP
import { adminConsole39Ops } from "../../lib/ops-configs/adminConsole39"; // A39 ADM
import { performance39Ops } from "../../lib/ops-configs/performance39"; // A39 PERF
import { calendar40Ops } from "../../lib/ops-configs/calendar40"; // A40
import { dashboard40Ops } from "../../lib/ops-configs/dashboard40"; // A40
import { performance40Ops } from "../../lib/ops-configs/performance40"; // A40
import { usability40Ops } from "../../lib/ops-configs/usability40"; // A40
import { reporting40Ops } from "../../lib/ops-configs/reporting40"; // A40
import { appeals40Ops } from "../../lib/ops-configs/appeals40"; // A40
import { helpOnboarding39Ops } from "../../lib/ops-configs/helpOnboarding39"; // A39 ONB
import { privacyOps38 } from "../../lib/ops-configs/prv38"; // A38 PRV
import { governanceOps38 } from "../../lib/ops-configs/gov38"; // A38 GOV
import { competencyOps38 } from "../../lib/ops-configs/cmp38"; // A38 CMP
import { filesLibraryOps38 } from "../../lib/ops-configs/fil38"; // A38 FIL/LIB/QBN
import { virtualLabOps } from "../../lib/ops-configs/sim37"; // A37 SIM
import { complianceDepthOps } from "../../lib/ops-configs/reg37"; // A37 REG
import { iamAdminOps } from "../../lib/ops-configs/iam"; // A36 IAM
import { libraryStaffOps, libraryTrainerOps } from "../../lib/ops-configs/lib"; // A36 LIB
import { trnOps } from "../../lib/ops-configs/trn"; // A34
import { calendarAdminOps } from "../../lib/ops-configs/cal"; // A34
import { cbaOps } from "../../lib/ops-configs/cba";
import { assignmentOps } from "../../lib/ops-configs/assignments";
import {
  attendanceRegistry,
  certificateRegistry,
  examRegistry,
  examDelivery,
} from "../../lib/ops-configs/registry";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/registry-ops", label: "Registry operations" },
];
const tabs = {
  "Calendar tools (A40)": calendar40Ops,
  "Role dashboards (A40)": dashboard40Ops,
  "Performance testing and scaling (A40)": performance40Ops,
  "Usability (A40)": usability40Ops,
  "Reports (A40)": reporting40Ops,
  "Appeals (A40)": appeals40Ops,
  "Data governance": dataGovernanceOps,
  "Accounts: lifecycle and sign-in": iamLifecycleOps,
  "Security hardening": securityHardeningOps,
  "Support desk": supportDeskOps,
  "Platform: flags, policies, locale, DR": platformOps38,
  "Privacy and data protection": privacyOps38,
  "Data governance (A38)": governanceOps38,
  "Competency and curriculum mapping": competencyOps38,
  "Files, library and translation": filesLibraryOps38,
  "Virtual labs": virtualLabOps,
  "Compliance depth": complianceDepthOps,
  Attendance: attendanceRegistry,
  Certificates: certificateRegistry,
  "Exams, access and grades": examRegistry,
  "Exam delivery": examDelivery,
  Assignments: assignmentOps,
  "Competency assessment": cbaOps,
  "Question bank": qbnOps,
  Quizzes: quizOps,
  "Quality assurance": qaOps,
  Trainers: trnOps,
  Calendar: calendarAdminOps,
  "Feedback and surveys": feedbackStaffOps,
  Communications: communicationsStaffOps,
  "External examiners": examinerOfficeOps,
  "Data exports": dataExportStaffOps,
  Security: securityOps,
  Files: fileLibraryOps,
  Library: libraryStaffOps,
  "Course reading": libraryTrainerOps,
  "Accounts and access": iamAdminOps,
  "Security governance": securityGovernanceOps,
  "Backup and recovery (A39)": backupRecovery39Ops,
  "Admin console (A39)": adminConsole39Ops,
  "Performance and resilience (A39)": performance39Ops,
  "Help and onboarding (A39)": helpOnboarding39Ops,
} as const;
export default function AdminRegistryOps() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState<keyof typeof tabs>("Attendance");
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Registry operations</h1>
      <div className="mt-2 flex flex-wrap gap-2 text-sm" role="tablist">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "btn-primary" : "btn-secondary"}
            onClick={() => setTab(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <OpsConsole key={tab} config={tabs[tab]} />
    </PortalShell>
  );
}
