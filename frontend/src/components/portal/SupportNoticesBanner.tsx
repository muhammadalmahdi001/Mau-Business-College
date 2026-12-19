// A31 SUP033 — active support-availability notices for students.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
type N = { id: string; title: string; body: string; endsAt: string };
export default function SupportNoticesBanner() {
  const [rows, setRows] = useState<N[]>([]);
  useEffect(() => {
    apiFetch<N[]>("/support-workflow/notices")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows.length) return null;
  return (
    <div role="status" className="mb-3 border-l-4 border-amber-500 bg-amber-50 p-3 text-sm">
      {rows.map((n) => (
        <p key={n.id}>
          <strong>{n.title}.</strong> {n.body}{" "}
          <span className="text-xs text-ink/60">Until {new Date(n.endsAt).toLocaleString()}</span>
        </p>
      ))}
    </div>
  );
}
