import { useState } from "react";
import { poe } from "../api/poeClient";
const EVENTS: Array<[string, string]> = [
  ["evidence_returned", "Evidence returned for correction"],
  ["deadline_reminder", "Deadline reminders"],
  ["feedback_available", "New feedback"],
  ["decision_recorded", "Assessment decision recorded (always sent)"],
];
/** POE-NOT-015 - each toggle previews what the server would actually do (mandatory notices cannot be switched off). */
export function NotificationPreferences({
  defaults,
}: {
  defaults: { email: boolean; in_app: boolean; sms: boolean };
}) {
  const [prefs, setPrefs]: [Record<string, boolean>, any] = useState({});
  const [preview, setPreview]: [Record<string, string>, any] = useState({});
  const toggle = async (event: string, on: boolean) => {
    setPrefs((p: any) => ({ ...p, [event]: on }));
    const r = await poe.call<any>("POE-NOT-015", {
      event,
      channel: "email",
      preferences: { [event]: { email: on } },
      defaults,
      hourLocal: new Date().getHours(),
    });
    setPreview((p: any) => ({
      ...p,
      [event]: r.send ? "You will receive this by email" : r.reason,
    }));
  };
  return (
    <fieldset>
      <legend>Email notifications</legend>
      {EVENTS.map(([k, label]) => (
        <div key={k}>
          <label>
            <input
              type="checkbox"
              checked={prefs[k] ?? defaults.email}
              onChange={(e: any) => toggle(k, e.target.checked)}
            />
            {label}
          </label>{" "}
          <small role="status">{preview[k]}</small>
        </div>
      ))}
    </fieldset>
  );
}
