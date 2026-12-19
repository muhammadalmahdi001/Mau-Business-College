// B6 survey question editor: add, reorder, remove and edit questions row by row. Nobody types a key by hand unless they want to.
import { Field, Check } from "../ui56";
import { SelectField } from "../b3shared";
import { Banner } from "../ui57";

export type Q = {
  id: string;
  type: string;
  prompt: string;
  required: boolean;
  options?: { id: string; label: string }[];
  min?: number;
  max?: number;
  lowLabel?: string;
  highLabel?: string;
};
const TYPES = [
  { id: "single", label: "Choose one" },
  { id: "multi", label: "Choose several" },
  { id: "scale", label: "Rating scale" },
  { id: "yesno", label: "Yes or no" },
  { id: "number", label: "A number" },
  { id: "text", label: "Free text" },
];
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30) || "choice";

export function QuestionBuilder({
  value,
  onChange,
  fixedFirst,
}: {
  value: Q[];
  onChange: (q: Q[]) => void;
  fixedFirst?: string;
}) {
  const set = (i: number, patch: Partial<Q>) =>
    onChange(value.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const c = [...value];
    [c[i], c[j]] = [c[j], c[i]];
    onChange(c);
  };
  const add = () => {
    let n = value.length + 1;
    while (value.some((q) => q.id === `q${n}`)) n++;
    onChange([
      ...value,
      { id: `q${n}`, type: "scale", prompt: "", required: false, min: 1, max: 5 },
    ]);
  };
  return (
    <div className="space-y-3">
      {fixedFirst && (
        <Banner>
          The question with the key <code>{fixedFirst}</code> is required: results for the regulator
          are worked out from it, so its options cannot be removed.
        </Banner>
      )}
      {value.map((q, i) => {
        const locked = q.id === fixedFirst;
        return (
          <div key={q.id} className="space-y-2 border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                Question {i + 1}
                {locked ? " (required by the regulator)" : ""}
              </p>
              <div className="flex gap-2 text-sm">
                <button
                  type="button"
                  className="min-h-[36px] underline disabled:opacity-40"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  Move up
                </button>
                <button
                  type="button"
                  className="min-h-[36px] underline disabled:opacity-40"
                  disabled={i === value.length - 1}
                  onClick={() => move(i, 1)}
                >
                  Move down
                </button>
                {!locked && (
                  <button
                    type="button"
                    className="min-h-[36px] text-red-700 underline"
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <Field
              label="Question"
              value={q.prompt}
              onChange={(v) => set(i, { prompt: v })}
              max={400}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label="Answer type"
                value={q.type}
                disabled={locked}
                options={TYPES}
                onChange={(v) =>
                  set(i, {
                    type: v,
                    ...(v === "scale" ? { min: 1, max: 5 } : {}),
                    ...(v === "single" || v === "multi"
                      ? {
                          options: q.options?.length
                            ? q.options
                            : [
                                { id: "yes", label: "Option 1" },
                                { id: "no", label: "Option 2" },
                              ],
                        }
                      : {}),
                  })
                }
              />
              <Check
                label="People must answer"
                checked={q.required}
                disabled={locked}
                onChange={(v) => set(i, { required: v })}
              />
            </div>
            {(q.type === "single" || q.type === "multi") && (
              <div className="space-y-1">
                {(q.options ?? []).map((o, k) => (
                  <div key={o.id + k} className="flex items-center gap-2">
                    <input
                      aria-label={`Option ${k + 1} of question ${i + 1}`}
                      className="input min-h-[40px] flex-1"
                      value={o.label}
                      onChange={(e) =>
                        set(i, {
                          options: (q.options ?? []).map((x, m) =>
                            m === k
                              ? {
                                  id: locked ? x.id : slug(e.target.value) + (k ? `_${k}` : ""),
                                  label: e.target.value,
                                }
                              : x,
                          ),
                        })
                      }
                    />
                    {!locked && (
                      <button
                        type="button"
                        className="min-h-[36px] text-sm text-red-700 underline"
                        disabled={(q.options ?? []).length <= 2}
                        onClick={() =>
                          set(i, { options: (q.options ?? []).filter((_, m) => m !== k) })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {!locked && (q.options ?? []).length < 12 && (
                  <button
                    type="button"
                    className="min-h-[36px] text-sm underline"
                    onClick={() =>
                      set(i, {
                        options: [
                          ...(q.options ?? []),
                          { id: `option_${(q.options ?? []).length + 1}`, label: "" },
                        ],
                      })
                    }
                  >
                    Add an option
                  </button>
                )}
              </div>
            )}
            {(q.type === "scale" || q.type === "number") && (
              <div className="grid gap-3 sm:grid-cols-4">
                <Field
                  label="Lowest"
                  type="number"
                  value={String(q.min ?? "")}
                  onChange={(v) => set(i, { min: v === "" ? undefined : Number(v) })}
                />
                <Field
                  label="Highest"
                  type="number"
                  value={String(q.max ?? "")}
                  onChange={(v) => set(i, { max: v === "" ? undefined : Number(v) })}
                />
                {q.type === "scale" && (
                  <>
                    <Field
                      label="Label for lowest"
                      value={q.lowLabel ?? ""}
                      onChange={(v) => set(i, { lowLabel: v })}
                      max={80}
                    />
                    <Field
                      label="Label for highest"
                      value={q.highLabel ?? ""}
                      onChange={(v) => set(i, { highLabel: v })}
                      max={80}
                    />
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="min-h-[44px] border border-navy px-3 text-sm text-navy"
        onClick={add}
        disabled={value.length >= 40}
      >
        Add a question
      </button>
    </div>
  );
}
