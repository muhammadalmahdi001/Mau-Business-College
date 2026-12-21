// A60 RPT030, RPT035, RPT037, RPT040 — who may see, export and e-mail each report, the written note on how each is calculated, the log of who looked at what, and runs that failed.
// Real routes (under /registry-rpt40): GET|POST /permissions, POST /permissions/remove, POST /permissions/recipients, GET /calculation, POST /calculation/:key,
// GET /access-log?key=&userId=&days=, GET /access-log/alerts, GET /runs/failures, GET /runs/:id.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, DataTable, Hint, Toggle, asArr, bool, num, saveCsv, str, type Rec } from "../ui57";
import { Go, ItemList, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, LineList, Select, State, listIn } from "../ui60";
import { reportName } from "./ReportRunner";

const B = "/registry-rpt40";
const ROLES = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "QA_OFFICER",
  "AUDITOR",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
].map((r) => ({
  id: r,
  label: r
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase()),
}));
const roleWord = (r: string) => ROLES.find((x) => x.id === r)?.label ?? r;

/* ---------- permissions ---------- */
function Permissions() {
  const q = useGet<unknown>(`${B}/permissions`);
  const act = useAction(q.reload);
  const check = useCall<Rec>();
  const [key, setKey] = useState("");
  const [role, setRole] = useState("TRAINER");
  const [view, setView] = useState(true);
  const [exp, setExp] = useState(false);
  const [mail, setMail] = useState(false);
  const [emails, setEmails] = useState<string[]>([""]);
  const rows = listIn(q.data);
  const tick = (b: boolean) => (b ? "✓" : "–");
  const bad = !view && (exp || mail);
  return (
    <div className="space-y-4">
      <Aside>
        Each report has standard rules for who may view, export and e-mail it. Add an override for a
        role to widen or narrow that. A person who cannot view a report cannot export or e-mail it
        either.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ul className="space-y-3">
              {rows.map((r) => {
                const defaults = asArr<Rec>(r, "defaults");
                const over = asArr<Rec>(r, "overrides");
                const defRoles =
                  Array.isArray(r.defaults) && typeof (r.defaults as unknown[])[0] === "string"
                    ? (r.defaults as string[])
                    : [];
                return (
                  <li key={pick(r, "key")} className="border border-line bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{reportName(pick(r, "key"))}</p>
                      <Go quiet onClick={() => setKey(pick(r, "key"))}>
                        Add an override
                      </Go>
                    </div>
                    {defRoles.length > 0 && (
                      <p className="mt-1 text-xs text-ink/60">
                        Standard access: {defRoles.map(roleWord).join(", ")}
                      </p>
                    )}
                    {defaults.length > 0 && (
                      <p className="mt-1 text-xs text-ink/60">
                        Standard access:{" "}
                        {defaults.map((d) => roleWord(pick(d, "role") || str(d))).join(", ")}
                      </p>
                    )}
                    {over.length > 0 ? (
                      <table className="mt-2 w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs uppercase tracking-wide text-ink/55">
                            <th className="py-1 font-normal">Role</th>
                            <th className="font-normal">View</th>
                            <th className="font-normal">Export</th>
                            <th className="font-normal">Email</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {over.map((o) => (
                            <tr key={pick(o, "role")} className="border-t border-line">
                              <td className="py-1">{roleWord(pick(o, "role"))}</td>
                              <td>{tick(bool(o.canView))}</td>
                              <td>{tick(bool(o.canExport))}</td>
                              <td>{tick(bool(o.canEmail))}</td>
                              <td className="text-right">
                                <TwoStep
                                  label="Remove"
                                  danger
                                  sure="Yes"
                                  onYes={() =>
                                    act.run(
                                      `${B}/permissions/remove`,
                                      "POST",
                                      { key: pick(r, "key"), role: pick(o, "role") },
                                      "Override removed.",
                                    )
                                  }
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="mt-1 text-xs text-ink/50">No overrides.</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
        <div className="space-y-4">
          <FormCard
            title="Set an override"
            submit="Save override"
            busy={act.busy}
            disabled={!key || bad}
            msg={act.msg}
            err={act.err}
            onSubmit={() =>
              act.run(
                `${B}/permissions`,
                "POST",
                { key, role, canView: view, canExport: exp, canEmail: mail },
                "Override saved.",
              )
            }
          >
            <Select
              label="Report"
              value={key}
              onChange={setKey}
              none="Choose a report…"
              options={rows.map((r) => ({ id: pick(r, "key"), label: reportName(pick(r, "key")) }))}
            />
            <Select label="Role" value={role} onChange={setRole} options={ROLES} />
            <Toggle label="May view" on={view} onChange={setView} />
            <Toggle label="May export" on={exp} onChange={setExp} />
            <Toggle label="May e-mail" on={mail} onChange={setMail} />
            {bad && <Hint>A role must be able to view before it can export or e-mail.</Hint>}
          </FormCard>
          <FormCard
            title="Check e-mail recipients"
            note="Reports may only be e-mailed to approved addresses."
            submit="Check"
            busy={check.busy}
            err={check.err}
            disabled={!key || !emails.some((e) => e.trim())}
            onSubmit={() =>
              check.call(`${B}/permissions/recipients`, "POST", {
                key,
                emails: emails.map((e) => e.trim()).filter(Boolean),
              })
            }
          >
            <LineList
              label="Addresses"
              items={emails}
              onChange={setEmails}
              max={20}
              placeholder="name@college.ac.ke"
              addLabel="Add an address"
            />
            {check.data && (
              <Banner tone="ok">All {num(check.data.recipients)} addresses are allowed.</Banner>
            )}
          </FormCard>
        </div>
      </div>
    </div>
  );
}

/* ---------- calculation notes ---------- */
function CalcNotes() {
  const q = useGet<unknown>(`${B}/calculation`);
  const act = useAction(q.reload);
  const [edit, setEdit] = useState("");
  const [formula, setFormula] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const rows = listIn(q.data);
  const start = (r: Rec) => {
    setEdit(pick(r, "key"));
    setFormula(pick(r, "formula"));
    setSources(asArr<string>(r, "sources").map(String));
  };
  const problems: string[] = [];
  if (formula.trim().length < 30)
    problems.push(`Explain it in at least 30 characters (now ${formula.trim().length}).`);
  if (formula.length > 4000) problems.push("Keep it under 4000 characters.");
  const src = sources.map((s) => s.trim()).filter(Boolean);
  if (!src.length) problems.push("List at least one source table.");
  return (
    <div className="space-y-4">
      <Aside>
        These notes appear under a report so that readers know how each figure was worked out. Plain
        words are best.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No notes."
              title={(r) => reportName(pick(r, "key"))}
              status={(r) => (bool(r.custom) ? "edited" : "standard")}
              meta={(r) => [
                { k: "Version", v: num(r.version) },
                { k: "Edited", v: r.updatedAt ? stampOf(r.updatedAt) : "Never" },
                { k: "Sources", v: asArr<string>(r, "sources").join(", ") || "—" },
              ]}
              body={(r) => <p className="whitespace-pre-wrap text-sm">{pick(r, "formula")}</p>}
              actions={(r) => (
                <Go quiet onClick={() => start(r)}>
                  Edit note
                </Go>
              )}
            />
          )}
        </Loaded>
        <FormCard
          title={edit ? `Edit: ${reportName(edit)}` : "Edit a note"}
          submit="Save note"
          busy={act.busy}
          disabled={!edit || problems.length > 0}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(
              `${B}/calculation/${encodeURIComponent(edit)}`,
              "POST",
              { formula: formula.trim(), sources: src },
              "Note saved.",
            )
          }
        >
          {!edit ? (
            <p className="text-sm text-ink/60">Choose “Edit note” on a report.</p>
          ) : (
            <>
              <Field
                label="How it is calculated"
                value={formula}
                onChange={setFormula}
                area
                rows={6}
                max={4000}
                required
              />
              <LineList
                label="Where the data comes from"
                items={sources}
                onChange={setSources}
                max={15}
                placeholder="Table or source name"
                addLabel="Add a source"
              />
              {problems.length > 0 && <Hint>{problems[0]}</Hint>}
            </>
          )}
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- access log and failures ---------- */
const ACTION_WORDS: Record<string, string> = {
  view: "Viewed",
  export_pdf: "Exported as PDF",
  export_xlsx: "Exported as Excel",
  export_csv: "Exported as CSV",
  email: "Email sent",
  denied: "Was refused",
};

function Activity() {
  const [days, setDays] = useState("30");
  const [key, setKey] = useState("");
  const log = useGet<unknown>(
    `${B}/access-log?days=${days}${key ? `&key=${encodeURIComponent(key)}` : ""}`,
  );
  const alerts = useGet<Rec>(`${B}/access-log/alerts`);
  const fails = useGet<unknown>(`${B}/runs/failures`);
  const rows = listIn(log.data);
  const heavy = asArr<unknown>(alerts.data, "heavyExporters");
  const denials = num(alerts.data?.denials);
  const failures = listIn(fails.data);
  const [show, setShow] = useState<"log" | "fail">("log");
  return (
    <div className="space-y-4">
      <Loaded q={alerts}>
        {() => (
          <>
            <FigureRow>
              <Figure
                label="Looked at in the last hour"
                value={
                  rows.filter((r) => Date.now() - new Date(str(r.createdAt)).getTime() < 3600000)
                    .length
                }
              />
              <Figure
                label="Heavy exporters"
                value={heavy.length}
                tone={heavy.length ? "danger" : "ok"}
              />
              <Figure
                label="Refused in the last hour"
                value={denials}
                tone={denials ? "warn" : "ok"}
              />
              <Figure
                label="Runs that failed"
                value={failures.length}
                tone={failures.length ? "warn" : "ok"}
              />
            </FigureRow>
            {heavy.length > 0 && (
              <Banner tone="danger" title="Someone has exported a lot in the last hour">
                Check the log below for who. A person who exports many reports quickly may be
                copying data out.
              </Banner>
            )}
          </>
        )}
      </Loaded>
      <div className="flex gap-2" role="group" aria-label="Log or failures">
        <Chip on={show === "log"} onClick={() => setShow("log")}>
          Access log
        </Chip>
        <Chip on={show === "fail"} onClick={() => setShow("fail")} count={failures.length}>
          Failed runs
        </Chip>
      </div>
      {show === "log" ? (
        <Block
          title="Who looked at what"
          action={
            <Go
              quiet
              disabled={!rows.length}
              onClick={() =>
                saveCsv(
                  "report-access-log.csv",
                  ["When", "Report", "Role", "What", "Detail"],
                  rows.map((r) => [
                    str(r.createdAt),
                    pick(r, "reportKey"),
                    pick(r, "role"),
                    ACTION_WORDS[pick(r, "action")] ?? pick(r, "action"),
                    pick(r, "detail"),
                  ]),
                )
              }
            >
              Download
            </Go>
          }
        >
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label="How far back"
              value={days}
              onChange={setDays}
              options={[
                { id: "1", label: "Today" },
                { id: "7", label: "7 days" },
                { id: "30", label: "30 days" },
                { id: "90", label: "90 days" },
              ]}
            />
            <Select
              label="Report"
              value={key}
              onChange={setKey}
              none="All reports"
              options={[
                "integration-health",
                "security-audit",
                "accessibility-audit",
                "data-quality",
                "quality-improvement",
                "appeals",
              ].map((k) => ({ id: k, label: reportName(k) }))}
            />
          </div>
          <Loaded q={log}>
            {() => (
              <DataTable
                caption="Report access log"
                rows={rows}
                rowKey={(r, i) => pick(r, "id") || String(i)}
                pageSize={12}
                empty="Nothing was recorded in this time."
                columns={[
                  {
                    key: "w",
                    head: "When",
                    cell: (r) => stampOf(r.createdAt),
                    sort: (r) => str(r.createdAt),
                  },
                  {
                    key: "r",
                    head: "Report",
                    cell: (r) => reportName(pick(r, "reportKey")),
                    sort: (r) => pick(r, "reportKey"),
                  },
                  {
                    key: "o",
                    head: "Role",
                    cell: (r) => roleWord(pick(r, "role")),
                    sort: (r) => pick(r, "role"),
                  },
                  {
                    key: "a",
                    head: "What",
                    cell: (r) => (
                      <State
                        tone={
                          pick(r, "action") === "denied"
                            ? "danger"
                            : pick(r, "action").startsWith("export")
                              ? "warn"
                              : "neutral"
                        }
                      >
                        {ACTION_WORDS[pick(r, "action")] ?? pick(r, "action")}
                      </State>
                    ),
                    sort: (r) => pick(r, "action"),
                  },
                ]}
              />
            )}
          </Loaded>
        </Block>
      ) : (
        <Block
          title="Runs that failed or are waiting to retry"
          hint="Failed runs try again by themselves a few times."
        >
          <Loaded q={fails}>
            {() => (
              <ItemList
                rows={failures}
                empty="No report has failed recently."
                title={(r) => `${reportName(pick(r, "reportKey"))} · ${stampOf(r.startedAt)}`}
                status={(r) => pick(r, "status")}
                meta={(r) => [
                  { k: "Attempt", v: num(r.attempt) },
                  { k: "Next try", v: r.nextRetryAt ? stampOf(r.nextRetryAt) : "None planned" },
                ]}
                body={(r) =>
                  pick(r, "message") || pick(r, "error") ? (
                    <span className="text-sm text-ink/70">
                      {pick(r, "message") || pick(r, "error")}
                    </span>
                  ) : null
                }
              />
            )}
          </Loaded>
        </Block>
      )}
    </div>
  );
}

export default function ReportGovernance() {
  const [part, setPart] = useState("perm");
  const parts = [
    { id: "perm", label: "Who may see reports" },
    { id: "calc", label: "How it is calculated" },
    { id: "act", label: "Activity and failures" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Report governance">
        {parts.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "perm" && <Permissions />}
      {part === "calc" && <CalcNotes />}
      {part === "act" && <Activity />}
    </div>
  );
}
