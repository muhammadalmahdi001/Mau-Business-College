// A63 PERF — big-file upload that survives a bad connection: send in pieces, resume, check, finish or cancel.
// Real routes (under /registry-perf39): POST /uploads, POST /uploads/:id/chunk, GET /uploads/:id, POST /uploads/:id/complete, POST /uploads/:id/cancel.
import { useRef, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { useAction } from "../ui51";
import { Meter, TwoStep } from "../ui56";
import { Banner, bytes, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { Select } from "../ui60";
import { FactList } from "../ui61";
import { Section, Stat, Stats, useResult } from "../ui62";
import { P } from "./perfRoutes";

const SIZES = [
  { id: String(256 * 1024), label: "Small pieces (256 KB), best on a weak connection" },
  { id: String(1024 * 1024), label: "Medium pieces (1 MB)" },
  { id: String(4 * 1024 * 1024), label: "Large pieces (4 MB), best on a fast connection" },
];
const PURPOSES = [
  { id: "course-material", label: "Course material" },
  { id: "recording", label: "Class recording" },
  { id: "evidence", label: "Practical evidence" },
  { id: "import", label: "Data import" },
];

const toBase64 = (buf: ArrayBuffer) => {
  let s = "";
  const a = new Uint8Array(buf);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const sha256 = async (f: File) => {
  const d = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

type Run = { id: string; file: File; chunk: number; total: number; sent: Set<number> };

export function UploadPanel() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [size, setSize] = useState(String(1024 * 1024));
  const [purpose, setPurpose] = useState("course-material");
  const [run, setRun] = useState<Run | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "paused" | "done" | "cancelled">("idle");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const stop = useRef(false);
  const status = useResult<unknown>();
  const finish = useAction();

  const missing = (r: Run) =>
    Array.from({ length: r.total }, (_, i) => i).filter((i) => !r.sent.has(i));

  const send = async (r: Run) => {
    stop.current = false;
    setState("sending");
    setErr("");
    for (const i of missing(r)) {
      if (stop.current) {
        setState("paused");
        return;
      }
      const piece = r.file.slice(i * r.chunk, Math.min(r.file.size, (i + 1) * r.chunk));
      try {
        await apiFetch(P.chunk(r.id), {
          method: "POST",
          body: JSON.stringify({ index: i, data: toBase64(await piece.arrayBuffer()) }),
        });
        r.sent.add(i);
        setRun({ ...r, sent: new Set(r.sent) });
      } catch (e) {
        setErr(
          `${(e as Error).message || "A piece did not go through."} Press Resume to carry on from piece ${i + 1}.`,
        );
        setState("paused");
        return;
      }
    }
    setMsg("All pieces are sent. Check them, then finish the upload.");
    setState("idle");
  };

  const start = async () => {
    if (!file) return;
    setErr("");
    setMsg("");
    try {
      const chunk = Number(size);
      const created = await apiFetch<Rec>(P.uploadStart, {
        method: "POST",
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          totalBytes: file.size,
          chunkBytes: chunk,
          purpose,
        }),
      });
      const id = str(rec(created).id ?? rec(created).uploadId);
      if (!id) {
        setErr("The server did not give this upload a number.");
        return;
      }
      const r: Run = {
        id,
        file,
        chunk,
        total: Math.max(1, Math.ceil(file.size / chunk)),
        sent: new Set(),
      };
      setRun(r);
      void send(r);
    } catch (e) {
      setErr((e as Error).message || "Could not start the upload.");
    }
  };

  const done = run ? run.sent.size : 0;
  const pct = run ? Math.round((done / run.total) * 100) : 0;
  const busy = state === "sending";
  const allIn = !!run && done === run.total;

  return (
    <div className="space-y-4">
      <Banner>
        Large files are cut into pieces and sent one at a time. If the connection drops, you resume
        from the piece that failed instead of starting again.
      </Banner>
      <Section title="1. Choose the file">
        <input
          ref={input}
          type="file"
          aria-label="File to upload"
          className="block text-sm"
          disabled={busy}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file && (
          <p className="text-sm">
            {file.name}, {bytes(file.size)}
          </p>
        )}
        <Select
          label="Piece size"
          value={size}
          onChange={setSize}
          options={SIZES}
          disabled={busy}
        />
        <Select
          label="What it is for"
          value={purpose}
          onChange={setPurpose}
          options={PURPOSES}
          disabled={busy}
        />
        <div className="flex flex-wrap gap-2">
          <Go disabled={!file || busy || !!run} onClick={() => void start()}>
            Start the upload
          </Go>
          {!file && (
            <span className="text-xs text-ink/60">Start is off until a file is chosen.</span>
          )}
        </div>
      </Section>
      {run && (
        <Section title="2. Sending">
          <Stats>
            <Stat label="Pieces sent" value={`${done} of ${run.total}`} />
            <Stat label="Sent" value={bytes(Math.min(run.file.size, done * run.chunk))} />
            <Stat label="Upload number" value={run.id.slice(0, 8)} />
            <Stat
              label="State"
              value={
                state === "sending"
                  ? "Sending"
                  : state === "paused"
                    ? "Paused"
                    : allIn
                      ? "All sent"
                      : state
              }
            />
          </Stats>
          <Meter value={pct} label={`${pct}% sent`} />
          <div className="flex flex-wrap gap-2">
            {busy && (
              <Go quiet onClick={() => (stop.current = true)}>
                Pause
              </Go>
            )}
            {!busy && !allIn && state !== "cancelled" && (
              <Go onClick={() => void send(run)}>Resume</Go>
            )}
            <Go quiet onClick={() => void status.run(P.upload(run.id))}>
              Ask the server what it has
            </Go>
          </div>
          {err && (
            <p role="alert" className="text-sm text-red-700">
              {err}
            </p>
          )}
          {msg && (
            <p role="status" className="text-sm text-green-800">
              {msg}
            </p>
          )}
          {status.data !== null && <FactList data={rec(status.data)} />}
          {status.err && (
            <p role="alert" className="text-sm text-red-700">
              {status.err}
            </p>
          )}
        </Section>
      )}
      {run && allIn && state !== "done" && (
        <Section
          title="3. Finish"
          note="The server joins the pieces. A fingerprint of the file lets it check nothing was damaged on the way."
        >
          <Go
            busy={finish.busy}
            onClick={async () => {
              const hash = await sha256(run.file);
              if (
                await finish.run(
                  P.complete(run.id),
                  "POST",
                  { sha256: hash },
                  "The upload is complete and checked.",
                )
              )
                setState("done");
            }}
          >
            Join the pieces and check
          </Go>
          {finish.err && (
            <p role="alert" className="text-sm text-red-700">
              {finish.err}
            </p>
          )}
        </Section>
      )}
      {state === "done" && (
        <Banner tone="ok">
          {finish.msg || "Done."} Upload number {run?.id}.
        </Banner>
      )}
      {run && state !== "done" && state !== "cancelled" && (
        <div className="text-sm">
          <TwoStep
            danger
            label="Cancel this upload and throw away what was sent"
            sure="Yes, cancel it"
            onYes={async () => {
              stop.current = true;
              try {
                await apiFetch(P.cancel(run.id), { method: "POST" });
                setState("cancelled");
                setMsg("Upload cancelled.");
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          />
        </div>
      )}
      {state === "cancelled" && (
        <p className="text-sm">
          Cancelled.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setRun(null);
              setState("idle");
              setFile(null);
              setMsg("");
              setErr("");
              if (input.current) input.current.value = "";
            }}
          >
            Start a new one
          </button>
        </p>
      )}
    </div>
  );
}
