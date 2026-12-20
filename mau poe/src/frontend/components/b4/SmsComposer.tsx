import { useState } from "react";
import { useService } from "../../hooks/useService";
import { useDebounced } from "../../hooks/useDebounced";
/** POE-NOT-013 - live SMS length, encoding and segment count before sending. */
export function SmsStatsView({
  result,
}: {
  result: {
    encoding: string;
    units: number;
    segments: number;
    perSegment: number;
    remainingInLastSegment: number;
    withinLimit: boolean;
  };
}) {
  return (
    <p role="status" aria-live="polite" data-ok={result.withinLimit}>
      {result.encoding}: {result.units} unit(s), {result.segments} message part(s),{" "}
      {result.remainingInLastSegment} left in the last part
      {result.withinLimit ? "" : " — too long for this notification"}
    </p>
  );
}
export function SmsComposer({
  maxSegments = 3,
  onChange,
}: {
  maxSegments?: number;
  onChange?: (message: string, ok: boolean) => void;
}) {
  const [msg, setMsg] = useState("");
  const settled = useDebounced(msg, 250);
  const q = useService<any>(
    "POE-NOT-013",
    { message: settled || " ", maxSegments },
    `${settled}:${maxSegments}`,
  );
  return (
    <div>
      <label htmlFor="sms-msg">Message</label>
      <textarea
        id="sms-msg"
        value={msg}
        onChange={(e: any) => {
          setMsg(e.target.value);
          onChange?.(e.target.value, q.data?.withinLimit ?? true);
        }}
        aria-describedby="sms-stats"
      />
      <div id="sms-stats">
        {q.error ? (
          <p role="alert">{q.error.message}</p>
        ) : q.data && msg ? (
          <SmsStatsView result={q.data} />
        ) : null}
      </div>
    </div>
  );
}
