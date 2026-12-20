import { useRef, useState } from "react";
import { poe } from "../../api/poeClient";
import { announce } from "../kit/a11y";
import { ResultView } from "../kit/ResultView";
import { loadSession } from "../../console/session";
const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (b: ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", b));
const newId = () => `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
/** The same file for the same portfolio keeps the same upload id until it is saved, so choosing it again after a reload or a lost connection resumes instead of starting over. */
const resumeKey = (portfolio: string, f: File) =>
  `poe.upload.${portfolio}.${f.name}.${f.size}.${f.lastModified}`;
const remembered = (k: string): string | null => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const remember = (k: string, id: string | null) => {
  try {
    if (id) sessionStorage.setItem(k, id);
    else sessionStorage.removeItem(k);
  } catch {
    /* storage unavailable: no resume across reloads */
  }
};
/**
 * Resumable evidence upload (POE-ACC-009 → POE-EVID-001). The file is cut into chunks, each sent with its own SHA-256; a dropped connection resumes from exactly what the server reports as missing,
 * and the whole-file hash is checked at the end. The session id is kept so a reload can resume. Only after the file is complete does `commit` run the evidence rules and storage.
 */
export function UploadPanel() {
  const file = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [portfolioId, setPortfolioId] = useState("P1");
  const [title, setTitle] = useState("");
  const [alt, setAlt] = useState("");
  const [criteria, setCriteria] = useState("C1");
  const [pct, setPct] = useState(0);
  const [phase, setPhase] = useState<
    "idle" | "hashing" | "sending" | "checking" | "saving" | "done" | "error"
  >("idle");
  const [msg, setMsg] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const abort = useRef(false);
  const run = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    const f = file.current?.files?.[0] ?? cam.current?.files?.[0];
    if (!f) {
      setMsg("Choose a file first");
      return;
    }
    if (title.trim().length < 3) {
      setMsg("Give the evidence a title of at least 3 characters");
      return;
    }
    abort.current = false;
    setResult(null);
    setMsg("");
    setPct(0);
    try {
      setPhase("hashing");
      const whole = await f.arrayBuffer();
      const total = await sha(whole);
      const rk = resumeKey(portfolioId, f);
      const id = remembered(rk) ?? newId();
      remember(rk, id);
      const start: any = await poe.call("POE-ACC-009", {
        op: "start",
        id,
        portfolioId,
        filename: f.name,
        mime: f.type || "application/octet-stream",
        totalBytes: f.size,
      });
      setPhase("sending");
      let missing: Array<{ from: number; to: number }> = start.missing;
      const chunk: number = start.chunkSize;
      const sent = () => f.size - missing.reduce((n, m) => n + m.to - m.from, 0);
      let attempts = 0;
      while (missing.length) {
        if (abort.current) throw new Error("Upload cancelled");
        const r = missing[0];
        const end = Math.min(r.to, r.from + chunk);
        const part = whole.slice(r.from, end);
        try {
          const s = loadSession();
          const res = await fetch(`${poe.baseUrl}/uploads/${id}/chunk`, {
            method: "PUT",
            headers: {
              "x-chunk-offset": String(r.from),
              "x-chunk-sha256": await sha(part),
              "Content-Type": "application/octet-stream",
              ...(s ? { Authorization: `Bearer ${s.token}` } : {}),
            },
            body: part,
          });
          const b = await res.json().catch(() => ({}));
          if (!res.ok)
            throw Object.assign(new Error(b.message ?? `chunk failed (${res.status})`), {
              status: res.status,
            });
          missing = b.data.missing;
          attempts = 0;
          setPct(Math.round((sent() / f.size) * 100));
        } catch (err: any) {
          if (err.status && err.status < 500 && err.status !== 422) throw err; // a real refusal: do not retry
          if (++attempts > 5)
            throw new Error(
              `Connection kept failing. Your progress is saved; choose the same file and try again. (${err.message})`,
            );
          setMsg(`Connection problem; retrying (${attempts}/5)…`);
          await new Promise((ok) => setTimeout(ok, Math.min(8000, 500 * 2 ** attempts)));
          const st: any = await poe.call("POE-ACC-009", { op: "status", sessionId: id });
          missing = st.missing;
        }
      }
      setPhase("checking");
      setMsg("");
      await poe.call("POE-ACC-009", { op: "finish", sessionId: id, expectSha256: total });
      setPhase("saving");
      const out = await poe.call("POE-ACC-009", {
        op: "commit",
        sessionId: id,
        title: title.trim(),
        altText: alt.trim() || undefined,
        criterionIds: criteria.split(/[,\s]+/).filter(Boolean),
      });
      remember(rk, null);
      setResult(out);
      setPhase("done");
      announce((out as any).ok ? "Evidence uploaded" : "The file was not accepted");
    } catch (err: any) {
      setPhase("error");
      setMsg(err.message);
      announce(`Upload problem: ${err.message}`);
    }
  };
  const busy = ["hashing", "sending", "checking", "saving"].includes(phase);
  return (
    <article className="panel" aria-labelledby="up-h">
      <h2 id="up-h">Upload evidence</h2>
      <p className="code">POE-ACC-009 → POE-EVID-001</p>
      <p className="blurb">
        Large or unreliable connection? The upload resumes where it stopped. Each part and the whole
        file are checked with a hash; the type is read from the file itself, not its name.
      </p>
      <form onSubmit={run} noValidate>
        <div className="field">
          <label htmlFor="up-f">File</label>
          <input
            id="up-f"
            type="file"
            ref={file}
            disabled={busy}
            onChange={() => {
              if (cam.current) cam.current.value = "";
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="up-cam">Or take a photo with this device</label>
          <input
            id="up-cam"
            type="file"
            accept="image/*"
            capture="environment"
            ref={cam}
            disabled={busy}
            onChange={() => {
              if (file.current) file.current.value = "";
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="up-p">Portfolio</label>
          <input
            id="up-p"
            value={portfolioId}
            onChange={(e) => setPortfolioId(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label htmlFor="up-t">Title</label>
          <input
            id="up-t"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label htmlFor="up-a">Description for screen readers (images)</label>
          <input id="up-a" value={alt} onChange={(e) => setAlt(e.target.value)} disabled={busy} />
        </div>
        <div className="field">
          <label htmlFor="up-c">Criteria this shows</label>
          <input
            id="up-c"
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>
            {busy
              ? {
                  hashing: "Preparing…",
                  sending: `Sending ${pct}%`,
                  checking: "Checking…",
                  saving: "Saving…",
                }[phase as "hashing"]
              : "Upload"}
          </button>
          {busy && (
            <button
              type="button"
              onClick={() => {
                abort.current = true;
              }}
            >
              Cancel
            </button>
          )}
        </div>
        {busy && <progress max={100} value={pct} aria-label="Upload progress" />}
        {msg && (
          <p
            className={phase === "error" ? "err" : "muted"}
            role={phase === "error" ? "alert" : "status"}
          >
            {msg}
          </p>
        )}
      </form>
      {result !== null && <ResultView result={result} ms={null} ranAt={null} filename="upload" />}
    </article>
  );
}
