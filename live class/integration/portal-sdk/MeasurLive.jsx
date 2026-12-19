import { useEffect, useRef } from 'react';
import { mountMeasurLive } from './measur-live.js';
// React (JavaScript) wrapper. getToken should call YOUR portal API, which mints the token on the server.
export default function MeasurLive({ baseUrl, sessionId, getToken, height, onError }) {
  const box = useRef(null);
  useEffect(() => { if (!box.current) return undefined; const h = mountMeasurLive(box.current, { baseUrl, sessionId, getToken, height, onError }); return () => h.destroy(); }, [baseUrl, sessionId]);
  return <div ref={box} />;
}
