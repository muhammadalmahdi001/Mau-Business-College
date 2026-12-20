import { useState } from "react";
import { useService } from "../hooks/useService";
/** POE-REF-011 - configurable reflection template with live completeness from the server. */
export function ReflectionForm({
  template,
  onSubmit,
}: {
  template: { prompts: Array<{ key: string; label: string; required: boolean; minWords: number }> };
  onSubmit: (answers: Record<string, string>) => void;
}) {
  const [ans, setAns] = useState({} as Record<string, string>);
  const { data } = useService<any>("POE-REF-011", { template, answers: ans }, JSON.stringify(ans));
  return (
    <form
      onSubmit={(e: any) => {
        e.preventDefault();
        if (data?.complete) onSubmit(ans);
      }}
    >
      {template.prompts.map((p) => (
        <label key={p.key}>
          {p.label}
          {p.required ? " *" : ""} <small>({p.minWords}+ words)</small>
          <textarea
            value={ans[p.key] ?? ""}
            onChange={(e: any) => setAns((a: any) => ({ ...a, [p.key]: e.target.value }))}
          />
        </label>
      ))}
      <progress max={100} value={data?.progressPct ?? 0} aria-label="Reflection completeness" />
      <button type="submit" disabled={!data?.complete}>
        Submit reflection
      </button>
    </form>
  );
}
