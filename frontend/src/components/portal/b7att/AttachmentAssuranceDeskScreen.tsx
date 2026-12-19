// Attachment assurance desk: ATT-003 employer verification, ATT-011/012 follow-ups, ATT-014 assessments, ATT-010 supervisor feedback chase.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import EmployerVerificationPanel from "./EmployerVerificationPanel";
import FollowUpsPanel from "./FollowUpsPanel";
import AssessmentsPanel from "./AssessmentsPanel";
import FeedbackChasePanel from "./FeedbackChasePanel";
import ExpiryWatchPanel from "./ExpiryWatchPanel";

export default function AttachmentAssuranceDeskScreen() {
  const [tab, setTab] = useState("verify");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attachment assurance desk"
        intro="Make sure employers are safe to host learners, that every follow-up is closed, that workplace assessments happen, and that supervisors report on time."
      />
      <Tabs
        label="Attachment assurance"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "verify", label: "Employer verification" },
          { id: "follow", label: "Follow-ups" },
          { id: "assess", label: "Workplace assessments" },
          { id: "chase", label: "Supervisor reports" },
          { id: "expiry", label: "Expiry watch" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "verify" ? (
          <EmployerVerificationPanel />
        ) : tab === "follow" ? (
          <FollowUpsPanel />
        ) : tab === "assess" ? (
          <AssessmentsPanel />
        ) : tab === "chase" ? (
          <FeedbackChasePanel />
        ) : (
          <ExpiryWatchPanel />
        )}
      </TabPanel>
    </div>
  );
}
