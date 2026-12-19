// A61 QBN025-QBN028 — getting questions in and out of the bank in bulk: download the template, check a file before it is loaded, load it,
// export the bank in a format another system can read, and change many questions at once.
// Real routes (under /registry-qbn): GET /import/guide, GET /import/template.csv, POST /import/validate, POST /units/:id/bulk-create,
// GET /export/formats, GET /units/:id/export?format=&includeUnapproved=&tag=&topic=, POST /units/:id/bulk-edit.
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, useCall } from "../ui56";
import { Banner, asArr, clip, label as words, num, parseCsv, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { Aside, Block, FormCard, Inline, Select, TickGroup } from "../ui60";
import { TextFile, rowsIn, tags as splitTags, tx } from "../ui61";
import { downloadFrom } from "../../../lib/api";
import { QB, useQuestions } from "./QbShared";

/* ---------- import ---------- */
function Import({ unitId }: { unitId: string }) {
  const guide = useGet<unknown>(`${QB}/import/guide`);
  const check = useCall<unknown>();
  const load = useAction();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [err, setErr] = useState("");
  const grid = useMemo(() => (csv ? parseCsv(csv) : []), [csv]);
  const result = rec(check.data);
  const problems = asArr<Rec>(result.errors);
  const goodRows = num(result.valid ?? result.validRows ?? asArr(result.rows).length);
  const checked = check.data !== null;
  const clean = checked && problems.length === 0;
  const cols = rowsIn(guide.data, "columns");
  return (
    <div className="space-y-4">
      <Panel
        title="1. Get the template"
        note="The file must be a spreadsheet saved as CSV with these columns, in any order. The first row names the columns."
      >
        <Loaded q={guide}>
          {() => (
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {cols.length
                ? cols.map((c, i) => (
                    <li key={i} className="border border-line p-2">
                      <span className="font-medium">{tx(c, "name", "column", "key")}</span>
                      <span className="block text-xs text-ink/60">
                        {tx(c, "description", "meaning", "rule")}
                        {c.required ? " Required." : ""}
                      </span>
                    </li>
                  ))
                : asArr<string>(rec(guide.data).columns ?? guide.data).map((c) => (
                    <li key={String(c)} className="border border-line p-2">
                      {String(c)}
                    </li>
                  ))}
            </ul>
          )}
        </Loaded>
        <Go
          quiet
          onClick={() =>
            downloadFrom(`${QB}/import/template.csv`, "question-import-template.csv").catch((e) =>
              setErr((e as Error).message),
            )
          }
        >
          Download the template
        </Go>
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
      </Panel>
      <Panel
        title="2. Check your file"
        note="The file is read on this device and checked by the server. Nothing is added to the bank yet."
      >
        <TextFile
          label="Choose your CSV file"
          accept=".csv,text/csv"
          onText={(t, n) => {
            setCsv(t);
            setFileName(n);
            check.setData(null);
            load.clear();
          }}
        />
        {csv && (
          <>
            <p className="text-sm text-ink/70">
              {fileName}: {Math.max(0, grid.length - 1)} question{grid.length === 2 ? "" : "s"}{" "}
              found.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] border-collapse text-xs">
                <caption className="sr-only">First rows of the file</caption>
                <tbody>
                  {grid.slice(0, 5).map((r, i) => (
                    <tr
                      key={i}
                      className={i === 0 ? "bg-cream/60 font-medium" : "border-t border-line"}
                    >
                      {r.slice(0, 7).map((c, j) => (
                        <td key={j} className="max-w-[12rem] truncate px-2 py-1">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Go
              onClick={() => check.call(`${QB}/import/validate`, "POST", { csv })}
              busy={check.busy}
            >
              Check the file
            </Go>
          </>
        )}
        {check.err && (
          <p role="alert" className="text-sm text-red-700">
            {check.err}
          </p>
        )}
        {checked &&
          (clean ? (
            <Banner tone="ok" title="The file is ready">
              {goodRows
                ? `${goodRows} question${goodRows === 1 ? "" : "s"} can be added.`
                : "No problems were found."}
            </Banner>
          ) : (
            <Banner
              tone="danger"
              title={`${problems.length} problem${problems.length === 1 ? "" : "s"} to fix first`}
            >
              <ul className="mt-1 list-disc pl-5">
                {problems.slice(0, 20).map((p, i) => (
                  <li key={i}>
                    Line {num(p.line)}: {str(p.message)}
                  </li>
                ))}
              </ul>
              {problems.length > 20 && <p className="mt-1">…and {problems.length - 20} more.</p>}
            </Banner>
          ))}
      </Panel>
      <Panel
        title="3. Add the questions"
        note="Questions are added to the unit you chose at the top and wait for approval like any other new question."
      >
        <Go
          disabled={!clean || !unitId}
          busy={load.busy}
          onClick={() =>
            load.run(
              `${QB}/units/${unitId}/bulk-create`,
              "POST",
              { csv },
              "The questions were added.",
            )
          }
        >
          Add them to this unit
        </Go>
        {!clean && (
          <p className="text-xs text-ink/60">
            Check the file first; this opens when it has no problems.
          </p>
        )}
        {load.msg && (
          <p role="status" className="text-sm text-green-800">
            {load.msg}
          </p>
        )}
        {load.err && (
          <p role="alert" className="text-sm text-red-700">
            {load.err}
          </p>
        )}
      </Panel>
    </div>
  );
}

/* ---------- export ---------- */
function Export({ unitId }: { unitId: string }) {
  const formats = useGet<unknown>(`${QB}/export/formats`);
  const opts = useMemo(() => {
    const rows = asArr<unknown>(formats.data, "formats");
    const out = rows
      .map((f) =>
        typeof f === "string"
          ? { id: f, label: f.toUpperCase() }
          : {
              id: str(rec(f).id ?? rec(f).key ?? rec(f).format),
              label: str(rec(f).label ?? rec(f).name ?? rec(f).format).toUpperCase(),
            },
      )
      .filter((o) => o.id);
    return out.length
      ? out
      : [
          { id: "csv", label: "CSV (spreadsheet)" },
          { id: "json", label: "JSON" },
          { id: "gift", label: "GIFT (Moodle)" },
        ];
  }, [formats.data]);
  const [format, setFormat] = useState("csv");
  const [unapproved, setUnapproved] = useState(false);
  const [tag, setTag] = useState("");
  const [topic, setTopic] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      const qs = new URLSearchParams({ format });
      if (unapproved) qs.set("includeUnapproved", "1");
      if (tag.trim()) qs.set("tag", tag.trim());
      if (topic.trim()) qs.set("topic", topic.trim());
      await downloadFrom(
        `${QB}/units/${unitId}/export?${qs.toString()}`,
        `question-bank.${format === "gift" ? "txt" : format}`,
      );
    } catch (e) {
      setErr((e as Error).message || "The export did not work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormCard
      title="Export this unit's bank"
      note="By default only approved questions leave the bank. The file is made fresh each time and the export is recorded."
      submit="Download the file"
      busy={busy}
      err={err}
      onSubmit={go}
    >
      <Select
        label="Format"
        value={format}
        onChange={setFormat}
        options={opts}
        hint="CSV opens in a spreadsheet and loads back with the import above. GIFT loads into Moodle."
      />
      <Check
        label="Include questions that are not approved yet"
        checked={unapproved}
        onChange={setUnapproved}
      />
      <Inline>
        <Field label="Only this tag (optional)" value={tag} onChange={setTag} />
        <Field label="Only this topic (optional)" value={topic} onChange={setTopic} />
      </Inline>
    </FormCard>
  );
}

/* ---------- bulk edit ---------- */
const LEVELS = [
  { id: "", label: "Leave as it is" },
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
];
function BulkEdit({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  const [picked, setPicked] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState("");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState("");
  const [add, setAdd] = useState("");
  const [remove, setRemove] = useState("");
  const [find, setFind] = useState("");
  const act = useAction(bank.reload);
  const shown = bank.questions.filter(
    (q) =>
      !find.trim() ||
      q.prompt.toLowerCase().includes(find.trim().toLowerCase()) ||
      q.topic.toLowerCase().includes(find.trim().toLowerCase()),
  );
  const change: Rec = {};
  if (difficulty) change.difficulty = difficulty;
  if (topic.trim()) change.topic = topic.trim();
  if (marks.trim() && Number(marks) > 0) change.marks = Number(marks);
  if (splitTags(add).length) change.addTags = splitTags(add);
  if (splitTags(remove).length) change.removeTags = splitTags(remove);
  const nothing = Object.keys(change).length === 0;
  const over = picked.length > 200;
  return (
    <FormCard
      title="Change many questions at once"
      note="Tick the questions, then fill in only what should change. Anything left blank stays as it is. Up to 200 questions at a time."
      submit={`Change ${picked.length} question${picked.length === 1 ? "" : "s"}`}
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!picked.length || nothing || over}
      onSubmit={async () => {
        if (
          await act.run(
            `${QB}/units/${unitId}/bulk-edit`,
            "POST",
            { ids: picked, ...change },
            "The questions were changed.",
          )
        )
          setPicked([]);
      }}
    >
      <Field
        label="Find questions"
        value={find}
        onChange={setFind}
        placeholder="Part of the wording or the topic"
      />
      <div className="max-h-64 overflow-y-auto border border-line">
        <TickGroup
          legend={`Questions (${shown.length} shown, ${picked.length} ticked)`}
          columns={1}
          value={picked}
          onChange={setPicked}
          options={shown.slice(0, 150).map((q) => ({
            id: q.id,
            label: clip(q.prompt, 120),
            note: [q.type, q.difficulty, q.topic, q.tags.join(", ")].filter(Boolean).join(" · "),
          }))}
        />
      </div>
      <Inline>
        <button
          type="button"
          className="text-sm text-navy underline"
          onClick={() => setPicked(shown.slice(0, 150).map((q) => q.id))}
        >
          Tick all shown
        </button>
        <button type="button" className="text-sm text-navy underline" onClick={() => setPicked([])}>
          Clear ticks
        </button>
      </Inline>
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Difficulty" value={difficulty} onChange={setDifficulty} options={LEVELS} />
        <Field label="Topic" value={topic} onChange={setTopic} max={80} />
        <Field label="Marks" value={marks} onChange={(v) => setMarks(v.replace(/[^0-9]/g, ""))} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Add these tags" value={add} onChange={setAdd} hint="Separate with commas." />
        <Field
          label="Remove these tags"
          value={remove}
          onChange={setRemove}
          hint="Separate with commas."
        />
      </div>
      {over && <Banner tone="danger">Pick at most 200 questions.</Banner>}
      {!nothing && picked.length > 0 && (
        <Aside title="What will happen">
          {Object.entries(change)
            .map(
              ([k, v]) =>
                `${words(k.replace(/([A-Z])/g, " $1").toLowerCase())}: ${Array.isArray(v) ? v.join(", ") : String(v)}`,
            )
            .join(" · ")}
        </Aside>
      )}
    </FormCard>
  );
}

export default function QbImportExport({ unitId }: { unitId: string }) {
  const bank = useQuestions(unitId);
  return (
    <div className="space-y-5">
      <Tally
        items={[
          { k: "Questions in this unit", v: bank.questions.length },
          {
            k: "Not approved yet",
            v: bank.questions.filter((q) => !q.approved && !q.retired).length,
          },
        ]}
      />
      <Block title="Bring questions in">
        <Import unitId={unitId} />
      </Block>
      <div className="grid gap-4 lg:grid-cols-2">
        <Export unitId={unitId} />
        <BulkEdit unitId={unitId} />
      </div>
    </div>
  );
}
