// A62 — tabs that remember which one was open (per screen), so a refresh does not lose your place.
import { usePersisted } from "../ui57";
export { TabPanel, Tabs } from "../ui51";

export function usePersistedTab(key: string, initial: string): [string, (v: string) => void] {
  return usePersisted(key, initial);
}
