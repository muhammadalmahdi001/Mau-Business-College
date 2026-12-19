// B12-010 client: shows page N of a class PDF as a server-rendered image and mounts the B9-135 annotation overlay on it.
// window.__lcB12.annotatedPage.open(container, { sessionId, materialId, page, layer }) -> { setPage(n), reload(), close() }
export default async function ({ api }) {
  const H = { authorization: 'Bearer ' + api.token };
  const open = async (container, { sessionId, materialId, page = 1, layer = 'private' }) => {
    container.replaceChildren();
    container.style.position = 'relative';
    const img = document.createElement('img');
    img.style.cssText = 'display:block;width:100%;height:auto;user-select:none';
    img.alt = 'Page ' + page;
    container.append(img);
    let overlay = null,
      url = null,
      cur = page;
    const load = async n => {
      cur = n;
      const r = await fetch(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/b10/presentation/${encodeURIComponent(materialId)}/page/${n}`,
        { headers: H },
      );
      if (!r.ok) {
        container.dataset.error = 'page_' + r.status;
        return;
      }
      const blob = await r.blob();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      await new Promise(ok => {
        img.onload = ok;
        img.src = url;
      });
      overlay?.unmount?.();
      const mount = window.__lcB9?.annotate?.mount;
      if (mount) overlay = await mount(container, { materialId, page: n, layer });
    };
    await load(page);
    return {
      setPage: load,
      reload: () => load(cur),
      close: () => {
        overlay?.unmount?.();
        if (url) URL.revokeObjectURL(url);
        container.replaceChildren();
      },
    };
  };
  window.__lcB12 = Object.assign(window.__lcB12 || {}, { annotatedPage: { open } });
}
