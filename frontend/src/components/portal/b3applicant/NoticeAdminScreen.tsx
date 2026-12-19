// B3 APP-010 — admissions publish a new version of the data-protection notice and see who has not acknowledged it.
// Routes called: GET /registry-b3-applicant/staff/notice/{versions,report}; POST /staff/notice/preview, /staff/notice/publish
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when } from "../ui51";
import { Card, Field, Figure, FigureRow, Meter } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader } from "../ui57";
import { ActionButton } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-applicant";
type Version = {
  version: number;
  title: string;
  summary: string;
  body: string;
  changeNote: string;
  publishedBy: string;
  publishedAt: string;
  acknowledged: number;
};
type Report = {
  version: number;
  applicants: number;
  acknowledged: number;
  coveragePct: number;
  missing: { name: string; email: string; reference: string; programme: string }[];
};
type Preview = { problem: string | null; missing: string[]; nextVersion: number };

export default function NoticeAdminScreen() {
  const [tab, setTab] = useState("report");
  const versions = useGet<Version[]>(`${BASE}/staff/notice/versions`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Data-protection notice"
        intro="Publishing creates a new version. Applicants must acknowledge the latest one before they respond to an offer or file an appeal."
      />
      <Tabs
        label="Notice"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "report", label: "Who has acknowledged" },
          { id: "publish", label: "Publish a version" },
          { id: "history", label: "Versions" },
        ]}
      />
      {tab === "report" && (
        <TabPanel id="report">
          <Coverage />
        </TabPanel>
      )}
      {tab === "publish" && (
        <TabPanel id="publish">
          <Publish onDone={versions.reload} />
        </TabPanel>
      )}
      {tab === "history" && (
        <TabPanel id="history">
          <History q={versions} />
        </TabPanel>
      )}
    </div>
  );
}

function Coverage() {
  const q = useGet<Report | null>(`${BASE}/staff/notice/report`);
  return (
    <Loaded q={q} empty={<Empty>No notice has been published yet.</Empty>}>
      {(r) =>
        !r ? (
          <Empty>No notice has been published yet.</Empty>
        ) : (
          <>
            <FigureRow>
              <Figure label="Notice version" value={r.version} />
              <Figure label="Applicants with an open application" value={r.applicants} />
              <Figure label="Acknowledged" value={r.acknowledged} tone="ok" />
              <Figure label="Coverage" value={`${r.coveragePct}%`} />
            </FigureRow>
            <Meter label="Acknowledged" value={r.coveragePct} />
            {r.missing.length === 0 ? (
              <Banner tone="ok" title="Everyone has acknowledged">
                No applicant is waiting.
              </Banner>
            ) : (
              <DataTable
                caption="Applicants who have not acknowledged"
                rows={r.missing}
                rowKey={(m) => m.reference}
                columns={[
                  { key: "n", head: "Applicant", cell: (m) => m.name, sort: (m) => m.name },
                  { key: "r", head: "Reference", cell: (m) => m.reference },
                  {
                    key: "p",
                    head: "Programme",
                    cell: (m) => m.programme,
                    sort: (m) => m.programme,
                  },
                  { key: "e", head: "E-mail", cell: (m) => m.email },
                ]}
              />
            )}
          </>
        )
      }
    </Loaded>
  );
}

function Publish({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const [check, setCheck] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const draft = { title, summary, body, changeNote };
  const pub = useAction(() => {
    setTitle("");
    setSummary("");
    setBody("");
    setChangeNote("");
    setCheck(null);
    onDone();
  });
  const preview = async () => {
    setErr("");
    try {
      setCheck(
        await apiFetch<Preview>(`${BASE}/staff/notice/preview`, {
          method: "POST",
          body: JSON.stringify(draft),
        }),
      );
    } catch (e) {
      setErr((e as Error).message || "Could not check the draft.");
    }
  };
  const why = !title.trim()
    ? "Add a title."
    : !summary.trim()
      ? "Add a short summary."
      : body.trim().length < 200
        ? "The full text needs at least 200 characters."
        : "";
  return (
    <Card title="Write the notice">
      <div className="space-y-3">
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <Field
          label="Summary in plain words"
          value={summary}
          onChange={setSummary}
          area
          rows={2}
          max={700}
          hint="Shown above the full text."
        />
        <Field
          label="Full text"
          value={body}
          onChange={setBody}
          area
          rows={12}
          max={20000}
          hint="Say what you collect, why, who sees it, how long you keep it, and how to ask for correction or deletion."
        />
        <Field
          label="What changed since the last version"
          value={changeNote}
          onChange={setChangeNote}
          area
          rows={2}
          max={500}
          hint="Required from the second version on."
        />
        <div className="flex flex-wrap gap-2">
          <ActionButton kind="plain" disabled={!!why} why={why} onClick={() => void preview()}>
            Check the draft
          </ActionButton>
          <ActionButton
            busy={pub.busy}
            disabled={!!why || (!!check && !!check.problem)}
            why={why || check?.problem || ""}
            onClick={() =>
              void pub.run(
                `${BASE}/staff/notice/publish`,
                "POST",
                draft,
                "Published. Applicants will be asked to acknowledge it.",
              )
            }
          >
            Publish as new version
          </ActionButton>
        </div>
        {check &&
          (check.problem ? (
            <Banner tone="danger" title="Fix this first">
              {check.problem}
            </Banner>
          ) : (
            <Banner
              tone={check.missing.length ? "warn" : "ok"}
              title={`Ready to publish as version ${check.nextVersion}`}
            >
              {check.missing.length
                ? `The text does not yet cover: ${check.missing.join(", ")}.`
                : "The text covers every required topic."}
            </Banner>
          ))}
        <Hint>Publishing asks every applicant to acknowledge again.</Hint>
        <Notice msg={pub.msg} err={pub.err || err} />
      </div>
    </Card>
  );
}

function History({
  q,
}: {
  q: { data: Version[] | null; err: string; busy: boolean; reload: () => void };
}) {
  return (
    <Loaded q={q} empty={<Empty>No version has been published.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No version has been published.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((v) => (
              <li key={v.version}>
                <Card title={`Version ${v.version}: ${v.title}`}>
                  <p className="text-sm">
                    Published {when(v.publishedAt)} by {v.publishedBy} · {v.acknowledged}{" "}
                    acknowledged
                  </p>
                  {v.changeNote && <p className="text-sm text-ink/70">Change: {v.changeNote}</p>}
                  <details className="mt-2">
                    <summary className="min-h-[44px] cursor-pointer text-sm underline">
                      Read the text
                    </summary>
                    <div className="whitespace-pre-wrap text-sm">{v.body}</div>
                  </details>
                </Card>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
