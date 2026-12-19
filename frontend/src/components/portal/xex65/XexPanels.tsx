// A65 XEX — External examiner activity and exports. Real routes: GET /registry-ext/trail, GET /registry-ext/trail/summary, GET /registry-ext/trail/csv,
// POST /registry-ext/assessments/:id/export.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, nice, useAssessmentOptions } from "../ui61";
import { Section } from "../ui62";
import { apiFetch } from "../../../lib/api";
import { XE } from "./registry-extRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const SCOPES = [
  { id: "", label: "Any activity" },
  { id: "paper", label: "Opened the paper" },
  { id: "sample", label: "Viewed a sample" },
  { id: "export", label: "Exported" },
  { id: "evidence", label: "Viewed evidence" },
];

/** Saves text the server returned as a file, without asking the person to copy anything. */
function saveCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExaminerTrailPanel() {
  const dir = useDirectory();
  const [f, setF] = useState({ examiner: "", scope: "", refused: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const qs = [
    f.examiner && `examinerUserId=${f.examiner}`,
    f.scope && `scope=${f.scope}`,
    f.refused && `allowed=${f.refused === "yes" ? "false" : "true"}`,
  ]
    .filter(Boolean)
    .join("&");
  const trail = useGet<unknown>(`${XE.getTrail}${qs ? `?${qs}` : ""}`, [qs]);
  const sum = useGet<unknown>(`${XE.getTrailSummary}${f.scope ? `?scope=${f.scope}` : ""}`, [
    f.scope,
  ]);
  const who = (id: string) => dir.people.find((p) => p.id === id)?.label ?? "An examiner";
  const rows = rowsOf(trail.data);
  const per = rowsOf(sum.data);
  const download = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = rec(
        await apiFetch(
          `${XE.getTrailCsv}?${[f.examiner && `examinerUserId=${f.examiner}`, f.scope && `scope=${f.scope}`].filter(Boolean).join("&")}`,
        ),
      );
      if (str(r.csv)) saveCsv(str(r.filename) || "examiner-activity.csv", str(r.csv));
      else setErr("The server sent an empty file.");
    } catch (e) {
      setErr((e as Error).message || "The file could not be made.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <Banner>
        Every time an external examiner opens, views or exports something, or is refused, it is
        logged here.
      </Banner>
      <Section title="Per examiner">
        <Loaded q={sum}>
          {() =>
            per.length === 0 ? (
              <Empty>No examiner activity yet.</Empty>
            ) : (
              <ul className="grid gap-2 md:grid-cols-2">
                {per.map((p) => (
                  <li
                    key={str(p.examinerUserId)}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <div className="font-medium">{who(str(p.examinerUserId))}</div>
                    <Tally
                      items={[
                        { k: "Opened", v: num(p.opened) },
                        {
                          k: "Refused",
                          v: num(p.refused),
                          tone: num(p.refused) > 0 ? "warn" : undefined,
                        },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Activity log">
        <div className="grid gap-2 md:grid-cols-3">
          <PersonPicker
            labelText="Examiner"
            value={f.examiner}
            onChange={(v) => setF({ ...f, examiner: v })}
            people={dir.people}
            ok={dir.ok}
            roles={["EXTERNAL_EXAMINER"]}
          />
          <Select
            label="What they did"
            value={f.scope}
            onChange={(v) => setF({ ...f, scope: v })}
            options={SCOPES}
          />
          <Select
            label="Refused attempts"
            value={f.refused}
            onChange={(v) => setF({ ...f, refused: v })}
            options={[
              { id: "", label: "Show all" },
              { id: "yes", label: "Only refused" },
              { id: "no", label: "Only allowed" },
            ]}
          />
        </div>
        <div className="my-2 flex items-center gap-2">
          <Go quiet busy={busy} onClick={() => void download()}>
            Download as a spreadsheet
          </Go>
          {err && (
            <span role="alert" className="text-xs text-red-700">
              {err}
            </span>
          )}
        </div>
        <Loaded q={trail}>
          {() =>
            rows.length === 0 ? (
              <Empty>No activity matches.</Empty>
            ) : (
              <ul className="space-y-1 text-xs">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center gap-2 rounded border border-line bg-white p-2"
                  >
                    <StatusPill status={r.allowed === false ? "Refused" : "Allowed"} />
                    {who(str(r.examinerUserId))} · {nice(str(r.scope))} · {nice(str(r.action))} ·{" "}
                    {stamp(str(r.createdAt))}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

const EXPORTS = [
  { id: "paper", label: "The paper's questions" },
  { id: "sample", label: "My sample of scripts" },
  { id: "discrepancies", label: "My discrepancy reports" },
  { id: "report", label: "My report" },
];
export function ExaminerExportPanel() {
  const assess = useAssessmentOptions();
  const [f, setF] = useState({ aid: "", scope: "paper" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const bad = f.aid ? "" : "Choose the paper first.";
  return (
    <div className="space-y-3">
      <Banner>
        Exports remove anything that identifies a learner, carry a watermark with your account, and
        are limited to ten a day.
      </Banner>
      {msg && (
        <p role="status" className="text-sm text-green-800">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <FormCard
        title="Export for my review"
        submit="Download"
        busy={busy}
        disabled={!!bad}
        onSubmit={async () => {
          setBusy(true);
          setErr("");
          setMsg("");
          try {
            const r = rec(
              await apiFetch(XE.postAssessmentsExport(f.aid), {
                method: "POST",
                body: JSON.stringify({ scope: f.scope }),
              }),
            );
            if (!str(r.csv)) throw new Error("There was nothing to export for that.");
            saveCsv(str(r.filename) || "examiner-export.csv", str(r.csv));
            setMsg(
              `Saved ${num(r.rows)} rows. You can make ${num(r.exportsLeftToday)} more today.`,
            );
          } catch (e) {
            setErr((e as Error).message || "The export did not work.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {bad && <p className="text-xs text-ink/60">Downloading is off because: {bad}</p>}
        <Choose1
          label="Paper"
          value={f.aid}
          onChange={(v) => setF({ ...f, aid: v })}
          options={assess.options}
          none="Choose a paper…"
          wide
        />
        <Select
          label="What to export"
          value={f.scope}
          onChange={(v) => setF({ ...f, scope: v })}
          options={EXPORTS}
        />
      </FormCard>
    </div>
  );
}
