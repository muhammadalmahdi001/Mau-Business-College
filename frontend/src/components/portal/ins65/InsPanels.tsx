// A65 INS — Institutional reports: a catalogue of read-only reports with plain-language explanations, spreadsheet downloads and a record-access view.
// Real routes (under /insights): GET /finance-report, GET /competency, GET /competency.csv, GET /exam-incidents, GET /status-lifecycle, GET /ai-feedback, GET /moodle-health, GET /record-access,
// GET /issuance-register, GET /student-register.csv, GET /attachment-completion, GET /pseudonymised-results.
// Response shapes are loose, so each report shows every number as a fact and every list as a table.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Field, downloadFrom } from "../ui56";
import { Banner, Empty, rec, type Rec } from "../ui57";
import { Go } from "../ui59";
import { Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { Section } from "../ui62";
import { V } from "./insRoutes";

type Report = {
  id: string;
  label: string;
  about: string;
  path: string;
  csv?: string;
  csvName?: string;
  since?: boolean;
};
const REPORTS: Report[] = [
  {
    id: "fin",
    label: "Fees and money owed",
    about: "Money collected and outstanding for the last six months, grouped by how late it is.",
    path: V.getFinanceReport,
  },
  {
    id: "issue",
    label: "Certificates and letters issued",
    about: "Everything the college has issued since a date: certificates, transcripts and letters.",
    path: V.getIssuanceRegister,
    since: true,
  },
  {
    id: "comp",
    label: "Competency results",
    about: "How many learners are competent, not yet competent or still being assessed, by unit.",
    path: V.getCompetency,
    csv: V.getCompetencyCsv,
    csvName: "competency.csv",
  },
  {
    id: "inc",
    label: "Exam incidents",
    about: "Problems recorded during exams, with how each was resolved.",
    path: V.getExamIncidents,
  },
  {
    id: "life",
    label: "Where learners are in their studies",
    about: "How many learners are active, deferred, withdrawn, completed or graduated.",
    path: V.getStatusLifecycle,
  },
  {
    id: "att",
    label: "Industrial attachment progress",
    about: "How far learners are through their placements and what is still missing.",
    path: V.getAttachmentCompletion,
  },
  {
    id: "ai",
    label: "What learners think of AI help",
    about: "Ratings and comments on the AI tutor and other AI tools.",
    path: V.getAiFeedback,
  },
  {
    id: "moodle",
    label: "Learning-platform health",
    about: "Whether the link to the learning platform is working and when it last synchronised.",
    path: V.getMoodleHealth,
  },
  {
    id: "access",
    label: "Who has opened learner records",
    about: "A record of staff looking at learners’ files, for privacy reviews.",
    path: V.getRecordAccess,
  },
  {
    id: "pseudo",
    label: "Anonymised results for research",
    about:
      "Results with names replaced by codes. Learners who withdrew consent are left out, and small classes are hidden.",
    path: V.getPseudonymisedResults,
  },
];

function Shown({ data }: { data: unknown }) {
  const o = rec(data);
  const lists = Array.isArray(data)
    ? ([["Results", data as Rec[]]] as [string, Rec[]][])
    : Object.entries(o)
        .filter(
          ([, v]) =>
            Array.isArray(v) &&
            (v as unknown[]).length > 0 &&
            typeof (v as unknown[])[0] === "object",
        )
        .map(([k, v]) => [k, v as Rec[]] as [string, Rec[]]);
  const flat = Array.isArray(data)
    ? []
    : Object.entries(o).filter(([, v]) => typeof v === "object" && v !== null && !Array.isArray(v));
  if (lists.length === 0 && Object.keys(o).length === 0 && !Array.isArray(data))
    return <Empty>The report is empty.</Empty>;
  return (
    <div className="space-y-4">
      {!Array.isArray(data) && <FactList data={o} />}
      {flat.map(([k, v]) => (
        <FactList key={k} data={v} title={k.replace(/([A-Z])/g, " $1").toLowerCase()} />
      ))}
      {lists.map(([k, rows]) => (
        <AutoTable
          key={k}
          rows={rows}
          caption={k.replace(/([A-Z])/g, " $1").toLowerCase()}
          max={8}
        />
      ))}
    </div>
  );
}

export function ReportCataloguePanel({ allow }: { allow?: string[] }) {
  const list = REPORTS.filter((r) => !allow || allow.includes(r.id));
  const [id, setId] = useState(list[0]?.id ?? "");
  const r = REPORTS.find((x) => x.id === id);
  const [since, setSince] = useState("");
  const path = r ? `${r.path}${r.since && since ? `?since=${since}` : ""}` : null;
  const q = useGet<unknown>(path, [id, since]);
  const [dl, setDl] = useState("");
  const bad =
    r?.since && since && Number.isNaN(new Date(since).getTime()) ? "Choose a valid date." : "";
  return (
    <div className="space-y-4">
      <Select
        label="Report"
        value={id}
        onChange={(v) => {
          setId(v);
          setDl("");
        }}
        options={list.map((x) => ({ id: x.id, label: x.label }))}
      />
      {r && <Banner>{r.about}</Banner>}
      {r?.since && (
        <Field
          label="From (leave empty for the last year)"
          type="date"
          value={since}
          onChange={setSince}
        />
      )}
      {bad && (
        <p role="alert" className="text-sm text-red-700">
          {bad}
        </p>
      )}
      {dl && (
        <p role="alert" className="text-sm text-red-700">
          {dl}
        </p>
      )}
      {r?.csv && (
        <Go
          quiet
          onClick={() => {
            setDl("");
            downloadFrom(r.csv!, r.csvName ?? "report.csv").catch((e) =>
              setDl((e as Error).message || "Download failed."),
            );
          }}
        >
          Download as a spreadsheet
        </Go>
      )}
      <Section title={r?.label ?? "Report"}>
        <Loaded q={q}>{(d) => <Shown data={d} />}</Loaded>
      </Section>
    </div>
  );
}

export function RegisterDownloadsPanel() {
  const [dl, setDl] = useState("");
  const [busy, setBusy] = useState("");
  const get = (path: string, name: string) => {
    setDl("");
    setBusy(name);
    downloadFrom(path, name)
      .catch((e) => setDl((e as Error).message || "Download failed."))
      .finally(() => setBusy(""));
  };
  return (
    <div className="space-y-3">
      <Banner tone="warn">
        The learner register contains personal details. Download it only for a purpose you can
        explain, and delete the file afterwards.
      </Banner>
      {dl && (
        <p role="alert" className="text-sm text-red-700">
          {dl}
        </p>
      )}
      <Go
        busy={busy === "student-register.csv"}
        onClick={() => get(V.getStudentRegisterCsv, "student-register.csv")}
      >
        Download the learner register (spreadsheet)
      </Go>
      <Go
        quiet
        busy={busy === "competency.csv"}
        onClick={() => get(V.getCompetencyCsv, "competency.csv")}
      >
        Download competency results (spreadsheet)
      </Go>
      <p className="text-xs text-ink/60">Each download is recorded in the audit trail.</p>
    </div>
  );
}
