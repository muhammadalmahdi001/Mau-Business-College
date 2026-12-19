import { loadRegistry } from '../core/registry.mjs';

export async function registryIds() {
  const reg = await loadRegistry();
  return new Set([...reg.values()].filter((s) => s.actor === 'student').map((s) => s.id));
}
