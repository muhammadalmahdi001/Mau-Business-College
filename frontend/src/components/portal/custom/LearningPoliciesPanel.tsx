// A60 EXTN015 — learning policies at three levels: college-wide, per programme, per course. Shows the value in force for any course or programme and where it came from.
// Real routes (under /registry-extn44): GET /policies/definitions, GET /policies/effective?courseId=&programmeId=, PUT /policies/:key {value, scope, scopeId}, DELETE /policies/:key?scope=&scopeId=.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow } from "../ui56";
import { Pick } from "../ui52";
import { Hint, NumberField, Toggle, asArr, str, type Rec } from "../ui57";
import { Go, idOf, pick } from "../ui59";
import { Aside, Block, Select, State, listIn } from "../ui60";

const B = "/registry-extn44";
type Scope = "global" | "programme" | "course";
const SCOPE_WORDS: Record<string, string> = {
  global: "The whole college",
  programme: "This programme",
  course: "This course",
  default: "Standard value",
};
const NAMES: Record<string, string> = {
  late_penalty_pct_per_day: "Late penalty per day (%)",
  max_quiz_attempts: "Quiz attempts allowed",
  pass_mark_pct: "Pass mark (%)",
  attendance_min_pct: "Minimum attendance (%)",
  resubmission_limit: "Resubmissions after feedback",
  discussion_edit_window_min: "Minutes a post can be edited",
  inactivity_alert_days: "Days before an inactivity alert",
};
const nameOf = (k: string) =>
  NAMES[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function Row({
  def,
  eff,
  scope,
  scopeId,
  busy,
  onSet,
  onClear,
}: {
  def: Rec;
  eff: Rec | undefined;
  scope: Scope;
  scopeId: string;
  busy: boolean;
  onSet: (k: string, v: unknown) => void;
  onClear: (k: string) => void;
}) {
  const k = pick(def, "key");
  const type = str(def.type);
  const value = eff?.value ?? def.default;
  const own = str(eff?.source) === scope;
  const [v, setV] = useState(String(value));
  const [seen, setSeen] = useState(String(value));
  if (seen !== String(value)) {
    setSeen(String(value));
    setV(String(value));
  }
  const n = Number(v);
  const bad =
    type === "number" &&
    (!Number.isFinite(n) ||
      (def.min !== undefined && n < Number(def.min)) ||
      (def.max !== undefined && n > Number(def.max)));
  const changed = String(value) !== v;
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{nameOf(k)}</p>
          <p className="text-xs text-ink/60">{pick(def, "about")}</p>
          <p className="mt-1 text-xs">
            <State tone={own ? "ok" : "neutral"}>
              {own
                ? "Set here"
                : `Using: ${SCOPE_WORDS[str(eff?.source, "default")] ?? str(eff?.source)}`}
            </State>
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {type === "boolean" ? (
            <Toggle
              label={v === "true" ? "On" : "Off"}
              on={v === "true"}
              onChange={(x) => setV(String(x))}
            />
          ) : type === "choice" ? (
            <Select
              label="Value"
              value={v}
              onChange={setV}
              options={asArr<string>(def, "options").map((o) => ({
                id: String(o),
                label: String(o),
              }))}
            />
          ) : (
            <div className="w-32">
              <NumberField
                label="Value"
                value={v}
                onChange={setV}
                min={def.min === undefined ? undefined : Number(def.min)}
                max={def.max === undefined ? undefined : Number(def.max)}
              />
            </div>
          )}
          <Go
            onClick={() => onSet(k, type === "boolean" ? v === "true" : type === "number" ? n : v)}
            busy={busy}
            disabled={!changed || bad || (scope !== "global" && !scopeId)}
          >
            {scope === "global" ? "Save for the college" : "Save here"}
          </Go>
          {own && (
            <Go quiet onClick={() => onClear(k)} busy={busy}>
              Remove this setting
            </Go>
          )}
        </div>
      </div>
      {bad && (
        <p className="mt-1 text-xs text-red-700">
          Use a number from {String(def.min ?? "any")} to {String(def.max ?? "any")}.
        </p>
      )}
    </li>
  );
}

export default function LearningPoliciesPanel({
  source = "admin",
}: {
  source?: "admin" | "trainer";
}) {
  const [scope, setScope] = useState<Scope>(source === "admin" ? "global" : "course");
  const [scopeId, setScopeId] = useState("");
  const courses = useGet<unknown>(
    source === "admin" ? "/courses?state=active" : "/trainer-self/course-options",
  );
  const programmes = useGet<unknown>(scope === "programme" ? "/programmes" : null);
  const defs = useGet<unknown>(`${B}/policies/definitions`);
  const query =
    scope === "course" && scopeId
      ? `?courseId=${encodeURIComponent(scopeId)}`
      : scope === "programme" && scopeId
        ? `?programmeId=${encodeURIComponent(scopeId)}`
        : "";
  const eff = useGet<unknown>(`${B}/policies/effective${query}`, [scope, scopeId]);
  const act = useAction(eff.reload);
  const defRows = listIn(defs.data);
  const effRows = listIn(eff.data);
  const options = useMemo(() => {
    const src = scope === "course" ? courses.data : programmes.data;
    return asArr<Rec>(src, "items", "courses", "programmes").map((c) => ({
      id: idOf(c),
      label: `${pick(c, "code") ? `${pick(c, "code")} · ` : ""}${pick(c, "title", "name")}`,
    }));
  }, [scope, courses.data, programmes.data]);
  const set = (key: string, value: unknown) =>
    act.run(
      `${B}/policies/${encodeURIComponent(key)}`,
      "PUT",
      { value, scope, ...(scope === "global" ? {} : { scopeId }) },
      "Policy saved.",
    );
  const clear = (key: string) =>
    act.run(
      `${B}/policies/${encodeURIComponent(key)}?scope=${scope}${scope === "global" ? "" : `&scopeId=${encodeURIComponent(scopeId)}`}`,
      "DELETE",
      undefined,
      "That setting was removed. The next level up applies again.",
    );
  const custom = effRows.filter((r) => str(r.source) !== "default").length;
  return (
    <div className="space-y-4">
      <Aside title="How levels work">
        A course setting beats a programme setting, a programme setting beats the college setting,
        and the college setting beats the standard value. Remove a setting to fall back to the level
        above.
      </Aside>
      <FigureRow>
        <Figure label="Policies" value={defRows.length} />
        <Figure label="Changed from standard here" value={custom} />
      </FigureRow>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-2" role="group" aria-label="Level">
          {(source === "admin"
            ? (["global", "programme", "course"] as Scope[])
            : (["course"] as Scope[])
          ).map((s) => (
            <Chip
              key={s}
              on={scope === s}
              onClick={() => {
                setScope(s);
                setScopeId("");
              }}
            >
              {s === "global" ? "College" : s === "programme" ? "Programme" : "Course"}
            </Chip>
          ))}
        </div>
        {scope !== "global" && (
          <div className="min-w-[16rem]">
            <Pick
              label={scope === "course" ? "Course" : "Programme"}
              value={scopeId}
              onChange={setScopeId}
              options={options}
              none="Choose…"
            />
          </div>
        )}
      </div>
      <Notice msg={act.msg} err={act.err} />
      {scope !== "global" && !scopeId ? (
        <p className="text-sm text-ink/60">Choose a {scope} to see and change its policies.</p>
      ) : (
        <Loaded q={eff}>
          {() => (
            <Block title={scope === "global" ? "College-wide policies" : "Policies in force here"}>
              <ul className="space-y-2">
                {defRows.map((d) => (
                  <Row
                    key={pick(d, "key")}
                    def={d}
                    eff={effRows.find((e) => pick(e, "key") === pick(d, "key"))}
                    scope={scope}
                    scopeId={scopeId}
                    busy={act.busy}
                    onSet={set}
                    onClear={clear}
                  />
                ))}
              </ul>
              <Hint>{defRows.length} policies.</Hint>
            </Block>
          )}
        </Loaded>
      )}
    </div>
  );
}
