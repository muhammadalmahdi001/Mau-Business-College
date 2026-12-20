import { useRef, useState } from "react";
import { poe } from "../api/poeClient";
import { planChunks, chunksToSend, firstBytes } from "../lib/uploadPlanner";
const CHUNK = 1024 * 1024;
/**
 * POE-EVID-037 (type/size), POE-SEC-014 (content sniffing), POE-EVID-036 (alt text), POE-EVID-038 (resumable chunk tracking).
 * The byte transport itself is the host's file-store endpoint, passed in as `sendChunk`; this component never invents one.
 */
export function EvidenceUploader({
  sendChunk,
  onDone,
}: {
  sendChunk: (uploadId: string, c: { index: number; blob: any }) => Promise<{ hash: string }>;
  onDone: (r: { uploadId: string; fileName: string; altText?: string }) => void;
}) {
  const [msg, setMsg] = useState("" as string);
  const [pct, setPct] = useState(0);
  const [alt, setAlt] = useState("" as string);
  const [busy, setBusy] = useState(false);
  const session = useRef(null as any);
  async function upload(file: any) {
    setBusy(true);
    setMsg("");
    try {
      const v = await poe.call<any>("POE-EVID-037", {
        fileName: file.name,
        mime: file.type,
        sizeBytes: file.size,
      });
      if (!v.ok) throw new Error(v.problems.join("; "));
      const s = await poe.call<any>("POE-SEC-014", {
        head: await firstBytes(file),
        declaredMime: file.type,
      });
      if (!s.ok) throw new Error(s.problems.join("; "));
      const a = await poe.call<any>("POE-EVID-036", { mime: file.type, altText: alt });
      if (!a.ok) throw new Error(a.problems.join("; "));
      const uploadId = session.current?.session?.uploadId ?? crypto.randomUUID();
      const plan = planChunks(file.size, CHUNK);
      let st =
        session.current ??
        (await poe.call<any>("POE-EVID-038", {
          op: "start",
          uploadId,
          totalBytes: file.size,
          chunkSize: CHUNK,
        }));
      for (const c of chunksToSend(plan, st.missing)) {
        const { hash } = await sendChunk(uploadId, {
          index: c.index,
          blob: file.slice(c.start, c.end),
        });
        st = await poe.call<any>("POE-EVID-038", {
          op: "chunk",
          session: st.session,
          index: c.index,
          bytes: c.bytes,
          hash,
        });
        session.current = st;
        setPct(st.progressPct);
      }
      if (st.complete) {
        session.current = null;
        onDone({ uploadId, fileName: file.name, altText: alt || undefined });
        setMsg("Upload complete.");
      }
    } catch (e: any) {
      setMsg(`${e.message}${session.current ? " - you can retry; the upload will resume." : ""}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <label>
        Alt text / description (required for images)
        <input value={alt} onChange={(e: any) => setAlt(e.target.value)} />
      </label>
      <label>
        Evidence file
        <input
          type="file"
          disabled={busy}
          onChange={(e: any) => e.target.files?.[0] && upload(e.target.files[0])}
        />
      </label>
      <progress max={100} value={pct} aria-label="Upload progress" />{" "}
      <span role="status">{msg}</span>
    </div>
  );
}
