import { useState } from "react";
import { useService } from "../../hooks/useService";
import { useDebounced } from "../../hooks/useDebounced";
/** POE-SEC-031 - shows what employer or third-party details will be masked before text is saved or exported. */
export function PiiMaskView({
  result,
}: {
  result: {
    masked: string;
    findings: Array<{ kind: string; count: number }>;
    containsThirdPartyData: boolean;
  };
}) {
  return (
    <div>
      <h4>Preview with details masked</h4>
      <pre aria-label="Masked text">{result.masked}</pre>
      {result.findings.length === 0 ? (
        <p role="status">No personal or commercial details found.</p>
      ) : (
        <ul>
          {result.findings.map((f) => (
            <li key={f.kind}>
              {f.count} × {f.kind.replace(/_/g, " ")}
            </li>
          ))}
        </ul>
      )}
      {result.containsThirdPartyData && (
        <p role="note">This text mentions other people. Keep it only if the portfolio needs it.</p>
      )}
    </div>
  );
}
export function PiiMaskPreview({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial);
  const settled = useDebounced(text, 300);
  const q = useService<any>("POE-SEC-031", { text: settled || " " }, settled);
  return (
    <div>
      <label htmlFor="pii-in">Text to check</label>
      <textarea id="pii-in" value={text} onChange={(e: any) => setText(e.target.value)} />
      {q.error ? (
        <p role="alert">{q.error.message}</p>
      ) : q.data && text ? (
        <PiiMaskView result={q.data} />
      ) : null}
    </div>
  );
}
