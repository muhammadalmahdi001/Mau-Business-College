import { useEffect, useRef } from 'react';
import { mountMeasurLive } from './measur-live.js';
export interface MeasurLiveProps {
  baseUrl: string;
  sessionId?: string;
  getToken: () => Promise<string>;
  height?: string;
  onError?: (e: unknown) => void;
}
// React (TypeScript) wrapper. getToken should call YOUR portal API, which calls mintEmbedToken on the server.
export function MeasurLive({ baseUrl, sessionId, getToken, height, onError }: MeasurLiveProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const h = mountMeasurLive(box.current, { baseUrl, sessionId, getToken, height, onError });
    return () => h.destroy();
  }, [baseUrl, sessionId]);
  return <div ref={box} />;
}
export default MeasurLive;
