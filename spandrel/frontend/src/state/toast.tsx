import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { I } from "../ui/icons";

type Kind = "ok" | "bad" | "warn" | "info";
interface T {
  id: number;
  kind: Kind;
  text: string;
}
interface Ctx {
  show: (kind: Kind, text: string) => void;
  ok: (t: string) => void;
  fail: (t: string) => void;
  warn: (t: string) => void;
}
const C = createContext<Ctx>({ show() {}, ok() {}, fail() {}, warn() {} });
export const useToast = () => useContext(C);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const show = useCallback((kind: Kind, text: string) => {
    const id = Date.now() + Math.random();
    setItems((p) => [...p.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((p) => p.filter((x) => x.id !== id)), kind === "bad" ? 8000 : 4500);
  }, []);
  const value = useMemo<Ctx>(
    () => ({ show, ok: (t) => show("ok", t), fail: (t) => show("bad", t), warn: (t) => show("warn", t) }),
    [show],
  );
  return (
    <C.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === "ok" ? (
              <I.check width={18} />
            ) : t.kind === "bad" ? (
              <I.alert width={18} />
            ) : (
              <I.info width={18} />
            )}
            <div>{t.text}</div>
            <button className="x" aria-label="Dismiss" onClick={() => setItems((p) => p.filter((x) => x.id !== t.id))}>
              ×
            </button>
          </div>
        ))}
      </div>
    </C.Provider>
  );
}
