// A14 — run an async function over a list a few items at a time, keeping order. A 2,000-person email broadcast
// used to open 2,000 SMTP/SMS calls at once.
export async function mapInChunks<T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  const n = Math.max(1, Math.floor(size));
  for (let i = 0; i < items.length; i += n)
    out.push(...(await Promise.all(items.slice(i, i + n).map(fn))));
  return out;
}
