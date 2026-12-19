// A44 LIVE015 — full-page whiteboard for a live session: /live/:sessionId/whiteboard?host=1
import { useParams, useSearchParams } from "react-router-dom";
import WhiteboardCanvas from "../components/live/WhiteboardCanvas";

export default function LiveWhiteboardPage() {
  const { sessionId = "" } = useParams();
  const [q] = useSearchParams();
  return (
    <main style={{ padding: 16, maxWidth: 1320, margin: "0 auto" }}>
      <h1 style={{ fontSize: 20, marginBottom: 8 }}>Live whiteboard</h1>
      <WhiteboardCanvas sessionId={sessionId} canDraw isHost={q.get("host") === "1"} />
    </main>
  );
}
