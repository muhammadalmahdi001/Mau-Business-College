import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-VER-016/017 - minutes with attendance, quorum and action capture; server returns quorum status and the action list. */
export function ModerationMinutes({
  invited,
  quorum,
  chairId,
  minutesBy,
  onSaved,
}: {
  invited: Array<{ id: string; name: string; role: string }>;
  quorum: number;
  chairId: string;
  minutesBy: string;
  onSaved?: (r: any) => void;
}) {
  const [present, setPresent]: [Record<string, boolean>, any] = useState({});
  const [items, setItems]: [any[], any] = useState([
    { topic: "", decision: "", actionOwnerId: "", dueOn: "" },
  ]);
  const [out, setOut] = useState(null as any);
  const [err, setErr] = useState("" as string);
  const save = async () => {
    setErr("");
    try {
      const r = await poe.call<any>("POE-VER-016", {
        meeting: {
          heldOn: new Date().toISOString().slice(0, 10),
          chairId,
          invitedIds: invited.map((i) => i.id),
          attendees: invited.map((i) => ({ id: i.id, role: i.role, present: !!present[i.id] })),
          quorum,
          agenda: items.map((i) => i.topic),
          items: items.map((i) => ({
            topic: i.topic,
            decision: i.decision,
            actionOwnerId: i.actionOwnerId || undefined,
            dueOn: i.dueOn || undefined,
          })),
          minutesBy,
        },
      });
      setOut(r);
      if (r.valid) onSaved?.(r);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <section>
      <fieldset>
        <legend>Attendance</legend>
        {invited.map((i) => (
          <label key={i.id}>
            <input
              type="checkbox"
              checked={!!present[i.id]}
              onChange={(e: any) => setPresent((p: any) => ({ ...p, [i.id]: e.target.checked }))}
            />
            {i.name} ({i.role})
          </label>
        ))}
      </fieldset>
      {items.map((it, k) => (
        <fieldset key={k}>
          <legend>Item {k + 1}</legend>
          <input
            aria-label="Topic"
            value={it.topic}
            onChange={(e: any) =>
              setItems(items.map((x, j) => (j === k ? { ...x, topic: e.target.value } : x)))
            }
          />
          <textarea
            aria-label="Decision"
            value={it.decision}
            onChange={(e: any) =>
              setItems(items.map((x, j) => (j === k ? { ...x, decision: e.target.value } : x)))
            }
          />
          <select
            aria-label="Action owner"
            value={it.actionOwnerId}
            onChange={(e: any) =>
              setItems(items.map((x, j) => (j === k ? { ...x, actionOwnerId: e.target.value } : x)))
            }
          >
            <option value="">No action</option>
            {invited.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
          <input
            aria-label="Due date"
            type="date"
            value={it.dueOn}
            onChange={(e: any) =>
              setItems(items.map((x, j) => (j === k ? { ...x, dueOn: e.target.value } : x)))
            }
          />
        </fieldset>
      ))}
      <button
        onClick={() =>
          setItems([...items, { topic: "", decision: "", actionOwnerId: "", dueOn: "" }])
        }
      >
        Add item
      </button>{" "}
      <button onClick={save}>Validate and save minutes</button>
      {err && <p role="alert">{err}</p>}
      {out && (
        <div role="status">
          <p>
            Present: {out.presentCount}; quorum {out.quorumMet ? "met" : "NOT met"}.
          </p>
          {out.problems.map((p: string) => (
            <p role="alert" key={p}>
              {p}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
