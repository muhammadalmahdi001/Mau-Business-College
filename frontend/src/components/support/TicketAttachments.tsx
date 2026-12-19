// A38 SUP009 — attach files to a support ticket. Uploads through the normal media endpoint (purpose "support": any signed-in person, up to 10 MB), links the file to the ticket, lists what is attached and
// downloads through the access-checked route. The server checks type, size and virus status; this control only shows what the server says.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, apiFetchBlob, uploadMedia } from "../../lib/api";

type Item = {
  id: string;
  name?: string;
  originalName?: string;
  sizeBytes?: number;
  createdAt?: string;
};
export default function TicketAttachments({ ticketId }: { ticketId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(
    () =>
      apiFetch<Item[]>(`/registry-sup37/tickets/${ticketId}/attachments`)
        .then(setItems)
        .catch(() => setItems([])),
    [ticketId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  async function pick(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setMsg(null);
    if (f.size > 10 * 1024 * 1024) return setMsg("Files can be up to 10 MB.");
    setBusy(true);
    setPct(0);
    try {
      const up = await uploadMedia(f, null, setPct, "support");
      await apiFetch(`/registry-sup37/tickets/${ticketId}/attachments`, {
        method: "POST",
        body: JSON.stringify({ assetId: up.id }),
      });
      await load();
      setMsg("File attached.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not attach that file.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function download(a: Item) {
    try {
      const { blob, filename } = await apiFetchBlob(`/registry-sup37/attachments/${a.id}/download`);
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = filename ?? a.name ?? a.originalName ?? "attachment";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not download.");
    }
  }
  async function remove(a: Item) {
    try {
      await apiFetch(`/registry-sup37/attachments/${a.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not remove.");
    }
  }
  return (
    <div className="mt-3 border-t border-ink/10 pt-3">
      <p className="text-xs font-medium">Files on this ticket</p>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-ink/60">None yet. Screenshots and PDFs help us help you.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => download(a)}
                className="truncate text-left underline"
              >
                {a.name ?? a.originalName ?? "File"}
              </button>
              <button
                type="button"
                onClick={() => remove(a)}
                className="text-ink/60 underline"
                aria-label={`Remove ${a.name ?? a.originalName ?? "file"}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="mt-2 inline-block text-xs">
        <span className="sr-only">Attach a file</span>
        <input
          ref={input}
          type="file"
          disabled={busy}
          onChange={(e) => void pick(e.target.files)}
          className="text-xs"
          accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.txt"
        />
      </label>
      {busy && (
        <p role="status" className="text-xs text-ink/70">
          Uploading… {pct}%
        </p>
      )}
      {msg && (
        <p role="status" className="mt-1 text-xs text-ink/70">
          {msg}
        </p>
      )}
    </div>
  );
}
