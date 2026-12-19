// B7-108 client: reports connection type and data-saver once on join and on change (Chromium browsers only; students only).
export default async function (c) {
  const conn = navigator.connection;
  if (!conn || c.isStaff) return {};
  let last = '';
  const send = () => {
    const k = conn.effectiveType + '|' + !!conn.saveData;
    if (k === last || !['slow-2g', '2g', '3g', '4g'].includes(conn.effectiveType)) return;
    last = k;
    c.api
      .post(`/api/v1/sessions/${c.sid}/b7/network-type`, {
        type: conn.effectiveType,
        saveData: !!conn.saveData,
        downlink: Number(conn.downlink) || 0,
      })
      .catch(() => {});
  };
  send();
  conn.addEventListener('change', send);
  return {
    stop() {
      conn.removeEventListener('change', send);
    },
  };
}
