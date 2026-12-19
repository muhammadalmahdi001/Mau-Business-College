// A44 LIVE015 — the live whiteboard canvas. Pen, shapes, text, eraser, undo, clear (host only), PNG export, and a poll loop that replays the shared board. Talks to the A43 whiteboard endpoints of the live-class router.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api";
import {
  COLORS,
  arrowHead,
  hitTest,
  replay,
  simplify,
  toNorm,
  toPx,
  type BoardItem,
  type Pt,
} from "../../lib/whiteboard-geometry";

type Tool = "pen" | "line" | "rect" | "ellipse" | "arrow" | "text" | "eraser";
type Props = { sessionId: string; canDraw: boolean; isHost: boolean; pollMs?: number };
const BASE = "/api/registry-live43";

export default function WhiteboardCanvas({ sessionId, canDraw, isHost, pollMs = 1500 }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [items, setItems] = useState<BoardItem[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(3);
  const draft = useRef<{ pts: Pt[]; start: Pt } | null>(null);
  const lastSeq = useRef(0);
  const ops = useRef<{ seq: number; op: string; payload: any; userId?: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [textAt, setTextAt] = useState<Pt | null>(null);
  const [textValue, setTextValue] = useState("");

  const draw = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.width,
      h = c.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const paint = (
      it:
        | BoardItem
        | { kind: "draftStroke"; points: Pt[] }
        | { kind: "draftShape"; shape: string; a: Pt; b: Pt },
    ) => {
      if (it.kind === "stroke" || it.kind === "draftStroke") {
        const pts = it.points;
        if (!pts.length) return;
        ctx.strokeStyle = (it as any).color ?? color;
        ctx.lineWidth = (it as any).size ?? size;
        ctx.beginPath();
        const [x0, y0] = toPx(pts[0], w, h);
        ctx.moveTo(x0, y0);
        if (pts.length === 1) ctx.lineTo(x0 + 0.1, y0);
        for (const p of pts.slice(1)) {
          const [x, y] = toPx(p, w, h);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (it.kind === "shape" || it.kind === "draftShape") {
        const sh = (it as any).shape as string;
        const [ax, ay] = toPx(it.a, w, h),
          [bx, by] = toPx(it.b, w, h);
        ctx.strokeStyle = (it as any).color ?? color;
        ctx.lineWidth = (it as any).size ?? size;
        ctx.beginPath();
        if (sh === "rect")
          ctx.rect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
        else if (sh === "ellipse")
          ctx.ellipse(
            (ax + bx) / 2,
            (ay + by) / 2,
            Math.abs(bx - ax) / 2,
            Math.abs(by - ay) / 2,
            0,
            0,
            Math.PI * 2,
          );
        else {
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          if (sh === "arrow") {
            const [h1, h2] = arrowHead(it.a, it.b);
            const [p1x, p1y] = toPx(h1, w, h),
              [p2x, p2y] = toPx(h2, w, h);
            ctx.moveTo(bx, by);
            ctx.lineTo(p1x, p1y);
            ctx.moveTo(bx, by);
            ctx.lineTo(p2x, p2y);
          }
        }
        ctx.stroke();
      } else if (it.kind === "text") {
        const [x, y] = toPx(it.at, w, h);
        ctx.fillStyle = it.color;
        ctx.font = `${it.size}px system-ui, sans-serif`;
        ctx.fillText(it.text, x, y);
      }
    };
    items.forEach(paint);
    const d = draft.current;
    if (d) {
      if (tool === "pen") paint({ kind: "draftStroke", points: d.pts });
      else if (tool !== "text" && tool !== "eraser")
        paint({ kind: "draftShape", shape: tool, a: d.start, b: d.pts[d.pts.length - 1] });
    }
  }, [items, tool, color, size]);
  useEffect(draw, [draw]);

  const refresh = useCallback(async () => {
    try {
      const r = await apiFetch<{
        ops: { seq: number; op: string; payload: any; userId?: string }[];
      }>(`${BASE}/sessions/${sessionId}/whiteboard?after=${lastSeq.current}`);
      if (r.ops?.length) {
        ops.current = [...ops.current, ...r.ops];
        lastSeq.current = Math.max(...r.ops.map((o) => o.seq));
        setItems(replay(ops.current));
      }
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sessionId]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);

  const send = async (op: string, payload: unknown) => {
    setBusy(true);
    try {
      await apiFetch(`${BASE}/sessions/${sessionId}/whiteboard`, {
        method: "POST",
        body: JSON.stringify({ op, payload }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const pos = (e: React.PointerEvent) => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return toNorm(
      (e.clientX - r.left) * (c.width / r.width),
      (e.clientY - r.top) * (c.height / r.height),
      c.width,
      c.height,
    );
  };
  const down = (e: React.PointerEvent) => {
    if (!canDraw || busy) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = pos(e);
    if (tool === "eraser") {
      const hit = hitTest(items, p);
      if (hit != null) void send("erase", { targetSeq: hit });
      return;
    }
    if (tool === "text") {
      setTextAt(p);
      setTextValue("");
      return;
    }
    draft.current = { pts: [p], start: p };
    draw();
  };
  const move = (e: React.PointerEvent) => {
    const d = draft.current;
    if (!d) return;
    d.pts.push(pos(e));
    draw();
  };
  const up = () => {
    const d = draft.current;
    draft.current = null;
    if (!d) return;
    const end = d.pts[d.pts.length - 1];
    if (tool === "pen") {
      const pts = simplify(d.pts);
      void send("stroke", { points: pts.length < 2 ? [pts[0], pts[0]] : pts, color, size });
    } else if (
      tool !== "text" &&
      tool !== "eraser" &&
      Math.hypot(end[0] - d.start[0], end[1] - d.start[1]) > 0.005
    )
      void send("shape", { shape: tool, a: d.start, b: end, color, size });
    else draw();
  };
  const undo = async () => {
    await send("undo", {});
  };
  const clearAll = async () => {
    if (!isHost) return;
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    await send("clear", {});
  };
  const placeText = async () => {
    const t = textValue.trim();
    if (textAt && t)
      await send("text", {
        at: textAt,
        text: t.slice(0, 200),
        color,
        size: Math.max(14, size * 5),
      });
    setTextAt(null);
    setTextValue("");
  };
  const exportPng = () => {
    const c = ref.current;
    if (!c) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `whiteboard-${sessionId.slice(-6)}.png`;
    a.click();
  };

  const tools: [Tool, string][] = [
    ["pen", "Pen"],
    ["line", "Line"],
    ["arrow", "Arrow"],
    ["rect", "Box"],
    ["ellipse", "Oval"],
    ["text", "Text"],
    ["eraser", "Erase"],
  ];
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div
        role="toolbar"
        aria-label="Whiteboard tools"
        style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}
      >
        {tools.map(([t, l]) => (
          <button
            key={t}
            type="button"
            disabled={!canDraw}
            aria-pressed={tool === t}
            onClick={() => setTool(t)}
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: tool === t ? "#1e3a8a" : "#fff",
              color: tool === t ? "#fff" : "#0f172a",
            }}
          >
            {l}
          </button>
        ))}
        <span aria-hidden style={{ width: 8 }} />
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            disabled={!canDraw}
            onClick={() => setColor(c)}
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              border: color === c ? "3px solid #1e3a8a" : "1px solid #94a3b8",
              background: c,
            }}
          />
        ))}
        <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          Size
          <input
            type="range"
            min={1}
            max={20}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            disabled={!canDraw}
          />
        </label>
        <button type="button" onClick={undo} disabled={!canDraw || busy}>
          Undo
        </button>
        <button type="button" onClick={exportPng}>
          Save PNG
        </button>
        {isHost && (
          <button type="button" onClick={clearAll} disabled={busy}>
            {confirmClear ? "Click again to clear for everyone" : "Clear all"}
          </button>
        )}
        {confirmClear && (
          <button type="button" onClick={() => setConfirmClear(false)}>
            Keep board
          </button>
        )}
      </div>
      <canvas
        ref={ref}
        width={1280}
        height={720}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Shared whiteboard"
        style={{
          width: "100%",
          maxWidth: 1280,
          aspectRatio: "16 / 9",
          border: "1px solid #cbd5e1",
          borderRadius: 12,
          touchAction: "none",
          background: "#fff",
          cursor: canDraw ? (tool === "eraser" ? "not-allowed" : "crosshair") : "default",
        }}
      />
      {textAt && (
        <div style={{ display: "flex", gap: 6 }}>
          <input
            autoFocus
            value={textValue}
            maxLength={200}
            onChange={(e) => setTextValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void placeText();
              if (e.key === "Escape") setTextAt(null);
            }}
            placeholder="Type the text, then press Enter"
            aria-label="Text to place on the board"
            style={{ flex: 1, padding: 6, border: "1px solid #cbd5e1", borderRadius: 8 }}
          />
          <button type="button" onClick={() => void placeText()}>
            Place
          </button>
          <button type="button" onClick={() => setTextAt(null)}>
            Cancel
          </button>
        </div>
      )}
      {!canDraw && (
        <p style={{ fontSize: 12, color: "#475569" }}>
          You can watch the board. The host has not given you drawing access.
        </p>
      )}
      {error && (
        <p role="alert" style={{ fontSize: 12, color: "#b91c1c" }}>
          {error}
        </p>
      )}
    </div>
  );
}
