// Listens for b6.media.revoke and closes the local peer connection to that person (the media panel exposes c.media.closePeer when present; otherwise the tile is hidden).
export default async function (c) {
  const off = c.on?.('b6.media.revoke', e => {
    const id = e.userId;
    if (id === c.me?.id) return;
    try {
      c.media?.closePeer?.(id);
    } catch {}
    document.querySelectorAll(`[data-user-id="${CSS.escape(String(id))}"]`).forEach(el => {
      el.hidden = true;
    });
  });
  return { stop: () => off?.() };
}
