// A64 FIL — shared pieces for file, library and translation screens: choosing a file you have sent, choosing a question, and a short list of recent files kept on this device.
// Real routes used here: POST /media (via uploadMedia), GET /exams/questions/:unitId.
import { useEffect, useState } from "react";
import { uploadMedia } from "../../../lib/api";
import { useGet } from "../ui51";
import { Banner, asArr, str, type Rec } from "../ui57";
import { Choose1, useUnitOptions, type Opt } from "../ui61";

const KEY = "a64-recent-files";
export type RecentFile = { id: string; name: string; mime: string; at: string };

export function readRecent(): RecentFile[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as RecentFile[]) : [];
  } catch {
    return [];
  }
}

function remember(f: RecentFile) {
  try {
    const next = [f, ...readRecent().filter((x) => x.id !== f.id)].slice(0, 25);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the file is still chosen for this visit */
  }
}

/** Pick a file already sent from this device, or send a new one. */
export function FilePick({
  value,
  onChange,
  accept,
  label = "File",
  courseId = null,
}: {
  value: string;
  onChange: (id: string, file?: RecentFile) => void;
  accept?: string;
  label?: string;
  courseId?: string | null;
}) {
  const [recent, setRecent] = useState<RecentFile[]>(() => readRecent());
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => setRecent(readRecent()), [value]);

  async function send(file: File | undefined) {
    if (!file) return;
    setErr("");
    setPct(0);
    try {
      const up = await uploadMedia(file, courseId, setPct);
      const r: RecentFile = {
        id: up.id,
        name: up.name || file.name,
        mime: file.type,
        at: new Date().toISOString(),
      };
      remember(r);
      setRecent(readRecent());
      onChange(up.id, r);
    } catch (e) {
      setErr((e as Error).message || "The file could not be sent.");
    } finally {
      setPct(null);
    }
  }

  return (
    <div className="space-y-2">
      <Choose1
        label={`${label} (sent from this device)`}
        value={value}
        onChange={(id) =>
          onChange(
            id,
            recent.find((r) => r.id === id),
          )
        }
        options={recent.map((r) => ({ id: r.id, label: r.name }))}
        none={recent.length ? "Choose a file you sent before…" : "No files sent yet"}
        wide
      />
      <label className="block text-sm font-medium">
        Or send a new file
        <input
          type="file"
          accept={accept}
          disabled={pct !== null}
          className="mt-1 block min-h-[44px] w-full text-sm"
          onChange={(e) => void send(e.target.files?.[0])}
        />
      </label>
      {pct !== null && (
        <p role="status" className="text-xs text-ink/70">
          Sending… {pct}%
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
    </div>
  );
}

export function useUnitQuestions(unitId: string) {
  const q = useGet<unknown>(unitId ? `/exams/questions/${unitId}` : null, [unitId]);
  const rows = Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "questions", "items");
  const options: Opt[] = rows.map((r) => ({
    id: str(r.id),
    label: str(r.prompt ?? r.text ?? r.stem, "Question")
      .replace(/\s+/g, " ")
      .slice(0, 90),
  }));
  return { options, rows, busy: q.busy, err: q.err };
}

/** Choose a unit, then one of its questions. */
export function QuestionPick({
  unitId,
  setUnitId,
  questionId,
  setQuestionId,
}: {
  unitId: string;
  setUnitId: (v: string) => void;
  questionId: string;
  setQuestionId: (v: string) => void;
}) {
  const units = useUnitOptions();
  const qs = useUnitQuestions(unitId);
  return (
    <div className="space-y-3">
      <Choose1
        label="Unit"
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setQuestionId("");
        }}
        options={units.options}
        none={units.busy ? "Loading units…" : "Choose a unit…"}
        wide
      />
      {unitId && qs.err && <Banner tone="danger">Questions could not be loaded: {qs.err}</Banner>}
      {unitId && (
        <Choose1
          label="Question"
          value={questionId}
          onChange={setQuestionId}
          options={qs.options}
          none={
            qs.busy
              ? "Loading questions…"
              : qs.options.length
                ? "Choose a question…"
                : "This unit has no questions"
          }
          wide
        />
      )}
    </div>
  );
}

export const kb = (n: number) =>
  n >= 1_048_576
    ? `${(n / 1_048_576).toFixed(1)} MB`
    : n >= 1024
      ? `${Math.round(n / 1024)} KB`
      : `${n} bytes`;
export const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
