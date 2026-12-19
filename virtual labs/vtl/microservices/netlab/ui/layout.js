// Automatic layout: arrange devices in layers by hop distance from the best-connected device, then save the positions.
import { h, patch, attempt, confirmDialog, toast } from "./kit.js";
import { linksOf, isHost } from "./netutil.js";

const COLUMN_GAP = 210;
const ROW_GAP = 120;

/** Compute {deviceId: {x, y}} without touching the server. */
export function computeLayout(topology) {
  const devices = Object.values(topology.devices);
  if (!devices.length) return {};

  const neighbours = Object.fromEntries(devices.map((d) => [d.id, new Set()]));
  for (const l of topology.links) {
    if (neighbours[l.a.dev] && neighbours[l.b.dev]) {
      neighbours[l.a.dev].add(l.b.dev);
      neighbours[l.b.dev].add(l.a.dev);
    }
  }

  // Start from the infrastructure device with most cables: that is usually the core.
  const infra = devices.filter((d) => !isHost(d));
  const rootCandidates = (infra.length ? infra : devices).sort(
    (a, b) =>
      linksOf(topology, b.id).length - linksOf(topology, a.id).length || a.id.localeCompare(b.id),
  );

  const layer = {};
  const order = [];
  const visit = (start) => {
    layer[start] = 0;
    const queue = [start];
    while (queue.length) {
      const id = queue.shift();
      order.push(id);
      for (const next of [...neighbours[id]].sort()) {
        if (layer[next] === undefined) {
          layer[next] = layer[id] + 1;
          queue.push(next);
        }
      }
    }
  };
  visit(rootCandidates[0].id);
  // Separate pieces of the network go in a block below the first.
  for (const d of rootCandidates) if (layer[d.id] === undefined) visit(d.id);
  for (const d of devices) if (layer[d.id] === undefined) visit(d.id);

  const byLayer = new Map();
  for (const id of order) {
    const k = layer[id];
    if (!byLayer.has(k)) byLayer.set(k, []);
    byLayer.get(k).push(id);
  }

  // Within a layer, sort by the average row of already-placed neighbours so cables cross less.
  const rowOf = {};
  const positions = {};
  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  for (const k of layers) {
    const ids = byLayer.get(k);
    const score = (id) => {
      const placed = [...neighbours[id]].filter((n) => rowOf[n] !== undefined);
      return placed.length ? placed.reduce((s, n) => s + rowOf[n], 0) / placed.length : 0;
    };
    ids.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
    const height = (ids.length - 1) * ROW_GAP;
    ids.forEach((id, i) => {
      const y = Math.round((i * ROW_GAP - height / 2) / 10) * 10;
      rowOf[id] = y;
      positions[id] = { x: k * COLUMN_GAP, y };
    });
  }
  return positions;
}

/** Ask, compute, save every position, and reload. */
export async function tidyLayout(ctx) {
  const topology = ctx.topology();
  const count = Object.keys(topology.devices).length;
  if (count < 2) {
    toast("There is nothing to arrange yet.");
    return;
  }
  const ok = await confirmDialog(
    "Tidy the layout",
    `Move all ${count} devices into layers from the best-connected device outwards? Only positions change. Your configuration and cables are untouched.`,
    { confirmLabel: "Tidy it" },
  );
  if (!ok) return;
  const positions = computeLayout(topology);
  let failed = 0;
  for (const [id, p] of Object.entries(positions)) {
    const res = await attempt(
      () =>
        patch(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(id)}`, { x: p.x, y: p.y }),
      { quiet: true },
    );
    if (!res) failed += 1;
  }
  await ctx.refresh({ quiet: true });
  ctx.canvas.fit();
  toast(
    failed ? `Moved ${count - failed} of ${count} devices` : "Layout tidied",
    failed ? "err" : "good",
  );
}
