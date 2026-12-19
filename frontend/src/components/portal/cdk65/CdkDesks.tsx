// A65 CDK — desks for credentials/documents (registry), documents (everyone) and knowledge sources (trainers).
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  DocumentRegisterPanel,
  EmbeddingConfigPanel,
  IssueCredentialsPanel,
  KnowledgeSearchPanel,
  KnowledgeSourcesPanel,
} from "./CdkPanels";

export function CredentialsDesk() {
  const [tab, setTab] = usePersistedTab("a65-cdk-reg", "issue");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Credentials and documents"
        intro="Issue and withdraw transcripts and certificates, and keep the register of documents on file."
      />
      <Tabs
        tabs={[
          { id: "issue", label: "Transcripts and certificates" },
          { id: "docs", label: "Document register" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "issue" && <IssueCredentialsPanel />}
        {tab === "docs" && <DocumentRegisterPanel staff />}
      </TabPanel>
    </div>
  );
}
export function MyDocumentsDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My documents"
        intro="Documents recorded against your account. Add a new version when a file changes."
      />
      <DocumentRegisterPanel staff={false} />
    </div>
  );
}
export function KnowledgeSourcesDesk({ admin }: { admin?: boolean }) {
  const [tab, setTab] = usePersistedTab("a65-cdk-kb", "sources");
  const tabs = [
    { id: "sources", label: "Sources" },
    { id: "search", label: "Search" },
    ...(admin ? [{ id: "cfg", label: "Indexing method" }] : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assistant knowledge"
        intro="The notes and papers the course assistant draws its answers from."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Sections" />
      <TabPanel id={tab}>
        {tab === "sources" && <KnowledgeSourcesPanel />}
        {tab === "search" && <KnowledgeSearchPanel />}
        {tab === "cfg" && <EmbeddingConfigPanel />}
      </TabPanel>
    </div>
  );
}
export const KnowledgeSourcesDeskAdmin = () => <KnowledgeSourcesDesk admin />;
