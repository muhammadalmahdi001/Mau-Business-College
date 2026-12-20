import { useState } from "react";
import { poe } from "../api/poeClient";
/** POE-SUB-010 - freezes the snapshot and shows the receipt. */
export function SubmissionPanel({
  portfolio,
  items,
  ready,
  previousSnapshotVersion,
}: {
  portfolio: any;
  items: any[];
  ready: boolean;
  previousSnapshotVersion?: number;
}) {
  const [receipt, setReceipt] = useState(null as any);
  const [err, setErr] = useState("" as string);
  const go = async () => {
    setErr("");
    try {
      setReceipt(
        (
          await poe.call<any>("POE-SUB-010", {
            portfolio,
            items,
            readinessPassed: ready,
            previousSnapshotVersion,
          })
        ).receipt,
      );
    } catch (e: any) {
      setErr(e.message);
    }
  };
  if (receipt)
    return (
      <dl aria-label="Submission receipt">
        <dt>Receipt</dt>
        <dd>{receipt.receiptNo}</dd>
        <dt>Submitted</dt>
        <dd>{receipt.submittedAt}</dd>
        <dt>Content hash</dt>
        <dd>
          <code>{receipt.contentSha256}</code>
        </dd>
      </dl>
    );
  return (
    <div>
      <button disabled={!ready} onClick={go}>
        Submit portfolio for assessment
      </button>
      {!ready && <p>Complete all readiness checks to enable submission.</p>}
      {err && <p role="alert">{err}</p>}
    </div>
  );
}
