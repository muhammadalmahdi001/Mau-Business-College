import { useSyncExternalStore } from "react";
import { isSessionReady, subscribeSession } from "./token-store";

/** True once the start-up session check has finished (signed in or not). */
export function useSessionReady(): boolean {
  return useSyncExternalStore(subscribeSession, isSessionReady, isSessionReady);
}
