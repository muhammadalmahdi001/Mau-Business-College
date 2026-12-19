// A65 CRR — Certificate office desk. Routes are listed in the header of CrrPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ApprovalChainPanel,
  CheckLinkPanel,
  CorrectionPanel,
  RevocationPanel,
  ShareLinksPanel,
} from "./CrrPanels";

export function CertificateOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a65-crr", "chain");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Certificate office"
        intro="Approval chain, revoking and correcting certificates, and the links people use to share them."
      />
      <Tabs
        tabs={[
          { id: "chain", label: "Approval chain" },
          { id: "revoke", label: "Revoke or reinstate" },
          { id: "correct", label: "Correct a grade" },
          { id: "share", label: "Share links" },
          { id: "check", label: "Check a link" },
        ]}
        value={tab}
        onChange={setTab}
        label="Certificate sections"
      />
      <TabPanel id={tab}>
        {tab === "chain" && <ApprovalChainPanel />}
        {tab === "revoke" && <RevocationPanel />}
        {tab === "correct" && <CorrectionPanel />}
        {tab === "share" && <ShareLinksPanel />}
        {tab === "check" && <CheckLinkPanel />}
      </TabPanel>
    </div>
  );
}
