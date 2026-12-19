// A65 MFK — desks for KUCCPS codes, books of account and the media library.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { BooksPanel, FinanceTrailPanel, KuccpsCodesPanel, MediaLibraryPanel } from "./MfkPanels";

export function KuccpsCodesDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="KUCCPS programme codes"
        intro="Set the code KUCCPS gave each programme and see the exports and placement files already handled."
      />
      <KuccpsCodesPanel />
    </div>
  );
}
export function BooksOfAccountDesk() {
  const [tab, setTab] = usePersistedTab("a65-mfk-books", "books");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Books of account"
        intro="Trial balance, the journal, adjusting entries, accounts, and the trail of who did what in finance."
      />
      <Tabs
        tabs={[
          { id: "books", label: "Books" },
          { id: "trail", label: "Audit trail" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "books" && <BooksPanel />}
        {tab === "trail" && <FinanceTrailPanel />}
      </TabPanel>
    </div>
  );
}
export function MediaLibraryDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Media library"
        intro="Every uploaded file you can see, with search, opening and safe deletion."
      />
      <MediaLibraryPanel />
    </div>
  );
}
