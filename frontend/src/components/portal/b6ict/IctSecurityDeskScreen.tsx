// B6 ICT security desk: ICT-012 domains and TLS, ICT-017 patches, ICT-021 secret rotation, IAM-030 inactive accounts, IAM-032 compromised accounts.
import { useState } from "react";
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import DomainPanel from "./DomainPanel";
import PatchPanel from "./PatchPanel";
import SecretPanel from "./SecretPanel";
import InactivePanel from "./InactivePanel";
import CompromisePanel from "./CompromisePanel";

export default function IctSecurityDeskScreen() {
  const [tab, setTab] = useState("domains");
  return (
    <div className="space-y-4">
      <PageHeader
        title="ICT security desk"
        intro="Certificates that are about to expire, software that needs patching, passwords that need changing, accounts nobody uses, and what to do when an account is stolen."
      />
      <Tabs
        label="ICT security"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "domains", label: "Domains and certificates" },
          { id: "patches", label: "Patches" },
          { id: "secrets", label: "Secret rotation" },
          { id: "inactive", label: "Unused accounts" },
          { id: "compromise", label: "Stolen accounts" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "domains" ? (
          <DomainPanel />
        ) : tab === "patches" ? (
          <PatchPanel />
        ) : tab === "secrets" ? (
          <SecretPanel />
        ) : tab === "inactive" ? (
          <InactivePanel />
        ) : (
          <CompromisePanel />
        )}
      </TabPanel>
    </div>
  );
}
