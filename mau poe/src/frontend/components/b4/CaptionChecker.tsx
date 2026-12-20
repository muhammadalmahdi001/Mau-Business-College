import { useState } from "react";
import { useServiceAction } from "../../hooks/useServiceAction";
/** POE-ACC-005 - checks a WebVTT caption file before it is attached to media evidence. */
export function CaptionResultView({
  result,
}: {
  result: {
    valid: boolean;
    problems: string[];
    cues: number;
    wordsPerMinute: number | null;
    coverageEndSec: number | null;
  };
}) {
  return result.valid ? (
    <p role="status">
      Captions look good: {result.cues} cue(s), about {result.wordsPerMinute} words per minute,
      ending at {result.coverageEndSec}s.
    </p>
  ) : (
    <div role="alert">
      <p>{result.problems.length} problem(s) found:</p>
      <ul>
        {result.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}
export function CaptionChecker({ mediaDurationSec }: { mediaDurationSec?: number }) {
  const [vtt, setVtt] = useState("");
  const act = useServiceAction<any>("POE-ACC-005");
  return (
    <form
      onSubmit={(e: any) => {
        e.preventDefault();
        act.run({ vtt, mediaDurationSec });
      }}
    >
      <label htmlFor="vtt">Caption file (WebVTT)</label>
      <textarea
        id="vtt"
        rows={8}
        value={vtt}
        onChange={(e: any) => setVtt(e.target.value)}
        spellCheck={false}
      />
      <button type="submit" disabled={act.busy || !vtt.trim()}>
        Check captions
      </button>
      {act.error && <p role="alert">{act.error.message}</p>}
      {act.data && <CaptionResultView result={act.data} />}
    </form>
  );
}
