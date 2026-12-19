// A60 EXTN013, EXTN014 — grading scales: bands drawn as a bar from 0 to 100 with gaps and overlaps called out, a pass mark, a default scale, and a "what grade is this mark?" check.
// Real routes (under /registry-extn44): GET|POST /grading-scales, PUT /grading-scales/:name/default, DELETE /grading-scales/:name, GET /grading-scales/convert?score=&scale=.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, NumberField, Toggle, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, pick } from "../ui59";
import { Aside, Block, FormCard, RowGrid, State, listIn } from "../ui60";

const B = "/registry-extn44";
type Band = { min: number; max: number; grade: string; points?: number; remark?: string };
const PALETTE = [
  "bg-forest",
  "bg-forest/70",
  "bg-gold",
  "bg-gold/70",
  "bg-red-500",
  "bg-red-700",
  "bg-ink/40",
  "bg-navy",
];

function bandsOf(r: Rec): Band[] {
  return asArr<Rec>(r, "bands").map((b) => ({
    min: num(b.min),
    max: num(b.max),
    grade: str(b.grade),
    points: b.points === undefined ? undefined : num(b.points),
    remark: str(b.remark),
  }));
}

export function scaleProblems(rows: Record<string, string>[], passMark: number): string[] {
  const out: string[] = [];
  const bands = rows
    .filter((r) => (r.grade ?? "").trim() || (r.min ?? "") !== "" || (r.max ?? "") !== "")
    .map((r) => ({ min: Number(r.min), max: Number(r.max), grade: (r.grade ?? "").trim() }));
  if (!bands.length) return ["Add at least one band."];
  for (const b of bands) {
    if (!Number.isFinite(b.min) || !Number.isFinite(b.max))
      out.push(`Band ${b.grade || "(unnamed)"} needs a lowest and a highest mark.`);
    else if (b.min > b.max) out.push(`Band ${b.grade} starts above where it ends.`);
    if (!b.grade) out.push("Every band needs a grade label.");
  }
  if (out.length) return out;
  const s = [...bands].sort((a, b) => a.min - b.min);
  if (s[0].min !== 0) out.push("The lowest band must start at 0.");
  if (s[s.length - 1].max !== 100) out.push("The highest band must end at 100.");
  for (let i = 1; i < s.length; i++) {
    if (s[i].min <= s[i - 1].max && s[i].min !== s[i - 1].max)
      out.push(`${s[i - 1].grade} and ${s[i].grade} overlap.`);
    else if (s[i].min !== s[i - 1].max + 1 && s[i].min !== s[i - 1].max)
      out.push(`There is a gap between ${s[i - 1].grade} and ${s[i].grade}.`);
  }
  if (!(passMark >= 0 && passMark <= 100)) out.push("The pass mark is 0 to 100.");
  return out;
}

function BandBar({ bands, pass }: { bands: Band[]; pass: number }) {
  const s = [...bands].sort((a, b) => a.min - b.min);
  return (
    <div>
      <div
        className="flex h-8 w-full overflow-hidden border border-line"
        role="img"
        aria-label={`Bands: ${s.map((b) => `${b.grade} ${b.min} to ${b.max}`).join(", ")}. Pass mark ${pass}.`}
      >
        {s.map((b, i) => (
          <div
            key={`${b.grade}-${i}`}
            className={`flex items-center justify-center text-xs text-white ${PALETTE[i % PALETTE.length]}`}
            style={{ width: `${Math.max(2, b.max - b.min + 1)}%` }}
            title={`${b.grade}: ${b.min} to ${b.max}`}
          >
            {b.grade}
          </div>
        ))}
      </div>
      <div className="relative mt-1 h-4 text-xs text-ink/60">
        <span className="absolute left-0">0</span>
        <span
          className="absolute -translate-x-1/2"
          style={{ left: `${Math.min(100, Math.max(0, pass))}%` }}
        >
          ▲ pass {pass}
        </span>
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}

export default function GradingScalesPanel({ canEdit = true }: { canEdit?: boolean }) {
  const q = useGet<unknown>(`${B}/grading-scales`);
  const act = useAction(q.reload);
  const conv = useCall<Rec>();
  const [name, setName] = useState("");
  const [pass, setPass] = useState("50");
  const [makeDefault, setMakeDefault] = useState(false);
  const [rows, setRows] = useState<Record<string, string>[]>([
    { min: "70", max: "100", grade: "A", points: "4", remark: "Distinction" },
    { min: "50", max: "69", grade: "B", points: "3", remark: "Pass" },
    { min: "0", max: "49", grade: "C", points: "0", remark: "Fail" },
  ]);
  const [score, setScore] = useState("");
  const [scale, setScale] = useState("");
  const scales = listIn(q.data);
  const problems = scaleProblems(rows, Number(pass));
  const preview: Band[] = rows
    .filter((r) => r.grade && r.min !== "" && r.max !== "")
    .map((r) => ({ min: Number(r.min), max: Number(r.max), grade: r.grade }));
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Scales" value={scales.length} />
        <Figure
          label="Default"
          value={pick(scales.find((s) => bool(s.isDefault)) ?? {}, "name") || "Built-in"}
        />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Block title="Scales in use">
          <Loaded q={q}>
            {() => (
              <ul className="space-y-3">
                {scales.map((s) => (
                  <li key={pick(s, "name")} className="border border-line bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        {pick(s, "name")} {bool(s.isDefault) && <State tone="ok">Default</State>}
                      </p>
                      {canEdit && pick(s, "id") !== "built-in" && (
                        <div className="flex gap-2">
                          {!bool(s.isDefault) && (
                            <Go
                              quiet
                              onClick={() =>
                                act.run(
                                  `${B}/grading-scales/${encodeURIComponent(pick(s, "name"))}/default`,
                                  "PUT",
                                  {},
                                  "Default scale changed.",
                                )
                              }
                              busy={act.busy}
                            >
                              Make default
                            </Go>
                          )}
                          {!bool(s.isDefault) && (
                            <TwoStep
                              label="Delete"
                              danger
                              sure="Yes, delete"
                              onYes={() =>
                                act.run(
                                  `${B}/grading-scales/${encodeURIComponent(pick(s, "name"))}`,
                                  "DELETE",
                                  undefined,
                                  "Scale deleted.",
                                )
                              }
                            />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-2">
                      <BandBar bands={bandsOf(s)} pass={num(s.passMark, 50)} />
                    </div>
                    <ul className="mt-2 grid gap-1 text-xs text-ink/70 sm:grid-cols-2">
                      {bandsOf(s).map((b, i) => (
                        <li key={i}>
                          <strong>{b.grade}</strong> {b.min}–{b.max}
                          {b.remark ? ` · ${b.remark}` : ""}
                          {b.points !== undefined ? ` · ${b.points} points` : ""}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
        </Block>
        <div className="space-y-4">
          <FormCard
            title="What grade is this mark?"
            submit="Check"
            busy={conv.busy}
            err={conv.err}
            disabled={score.trim() === "" || Number(score) < 0 || Number(score) > 100}
            onSubmit={() =>
              conv.call(
                `${B}/grading-scales/convert?score=${encodeURIComponent(score)}${scale ? `&scale=${encodeURIComponent(scale)}` : ""}`,
              )
            }
          >
            <NumberField
              label="Mark"
              value={score}
              onChange={setScore}
              min={0}
              max={100}
              suffix="out of 100"
            />
            <label className="block text-sm font-medium">
              Scale
              <select
                className="input mt-1 w-full"
                value={scale}
                onChange={(e) => setScale(e.target.value)}
              >
                <option value="">The default scale</option>
                {scales.map((s) => (
                  <option key={pick(s, "name")} value={pick(s, "name")}>
                    {pick(s, "name")}
                  </option>
                ))}
              </select>
            </label>
            {conv.data && (
              <Banner
                tone={bool(conv.data.pass ?? conv.data.passed) ? "ok" : "warn"}
                title={`Grade ${pick(conv.data, "grade") || "—"}`}
              >
                {num(conv.data.score)} on {pick(conv.data, "scale")}
                {pick(conv.data, "remark") ? ` · ${pick(conv.data, "remark")}` : ""}
                {conv.data.points !== undefined ? ` · ${num(conv.data.points)} points` : ""}
              </Banner>
            )}
          </FormCard>
          {canEdit ? (
            <FormCard
              title="Add a scale"
              submit="Save scale"
              busy={act.busy}
              disabled={name.trim().length < 2 || problems.length > 0}
              onSubmit={async () => {
                const ok = await act.run(
                  `${B}/grading-scales`,
                  "POST",
                  {
                    name: name.trim(),
                    passMark: Number(pass),
                    makeDefault,
                    bands: rows
                      .filter((r) => r.grade)
                      .map((r) => ({
                        min: Number(r.min),
                        max: Number(r.max),
                        grade: r.grade.trim(),
                        ...(r.points !== "" && r.points !== undefined
                          ? { points: Number(r.points) }
                          : {}),
                        ...(r.remark ? { remark: r.remark.trim() } : {}),
                      })),
                  },
                  "Scale saved.",
                );
                if (ok) setName("");
              }}
            >
              <Field label="Name" value={name} onChange={setName} required max={60} />
              <NumberField
                label="Pass mark"
                value={pass}
                onChange={setPass}
                min={0}
                max={100}
                suffix="%"
              />
              <RowGrid
                label="Bands"
                hint="Every mark from 0 to 100 must belong to exactly one band."
                columns={[
                  { key: "grade", head: "Grade", width: "4rem" },
                  { key: "min", head: "From", type: "number", width: "4rem" },
                  { key: "max", head: "To", type: "number", width: "4rem" },
                  { key: "points", head: "Points", type: "number", width: "4rem" },
                  { key: "remark", head: "Meaning" },
                ]}
                rows={rows}
                onChange={setRows}
                blank={{ grade: "", min: "", max: "", points: "", remark: "" }}
                max={20}
                addLabel="Add a band"
              />
              {preview.length > 0 && problems.length === 0 && (
                <BandBar bands={preview} pass={Number(pass)} />
              )}
              {problems.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-red-700">
                  {problems.slice(0, 4).map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              )}
              <Toggle label="Make this the default" on={makeDefault} onChange={setMakeDefault} />
            </FormCard>
          ) : (
            <Aside>
              Only academic administrators change grading scales. You can check a mark against any
              scale.
            </Aside>
          )}
          <Hint>Changing the default does not change grades already released.</Hint>
        </div>
      </div>
    </div>
  );
}
