import { useState } from "react";
import { useServiceAction } from "../../hooks/useServiceAction";
/** POE-ASSR-014 - an assessor's clarification request: the learner answers, the assessor closes. */
export function ClarificationView({
  request,
  overdue,
  hoursToDue,
  currentUserId,
  onAnswer,
  onClose,
  busy,
}: {
  request: any;
  overdue: boolean;
  hoursToDue: number | null;
  currentUserId: string;
  onAnswer?: (text: string) => void;
  onClose?: () => void;
  busy?: boolean;
}) {
  const [text, setText] = useState("");
  const mayAnswer = request.status === "open" && currentUserId === request.learnerId;
  const mayClose = request.status === "answered" && currentUserId === request.askedBy;
  return (
    <article aria-labelledby={`cl-${request.id}`} data-status={request.status}>
      <h4 id={`cl-${request.id}`}>Question from your assessor</h4>
      <p>{request.question}</p>
      {request.status === "open" && (
        <p role={overdue ? "alert" : "status"}>
          {overdue
            ? "This question is overdue."
            : `Please reply within ${Math.max(0, Math.round(hoursToDue ?? 0))} hours.`}
        </p>
      )}
      {request.answer && <blockquote>{request.answer}</blockquote>}
      {mayAnswer && (
        <div>
          <label htmlFor={`ans-${request.id}`}>Your answer</label>
          <textarea
            id={`ans-${request.id}`}
            value={text}
            onChange={(e: any) => setText(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || text.trim().length < 5}
            onClick={() => onAnswer?.(text)}
          >
            Send answer
          </button>
        </div>
      )}
      {mayClose && (
        <button type="button" disabled={busy} onClick={onClose}>
          Close question
        </button>
      )}
    </article>
  );
}
export function ClarificationThread({
  request: initial,
  currentUserId,
}: {
  request: any;
  currentUserId: string;
}) {
  const [request, setRequest] = useState(initial);
  const act = useServiceAction<any>("POE-ASSR-014");
  const go = async (action: string, text?: string) => {
    const r = await act.run({ request, action, text });
    if (r) setRequest(r.request);
  };
  return (
    <div>
      <ClarificationView
        request={request}
        overdue={act.data?.overdue ?? false}
        hoursToDue={act.data?.hoursToDue ?? null}
        currentUserId={currentUserId}
        busy={act.busy}
        onAnswer={(t) => go("answer", t)}
        onClose={() => go("close")}
      />
      {act.error && <p role="alert">{act.error.message}</p>}
    </div>
  );
}
