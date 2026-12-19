// Sends one anonymous device summary (counts and permission states only) for students, and reports getUserMedia failures by error NAME only.
export default async function (c) {
  if (c.isStaff) return {};
  const post = body => c.api.post(`/api/v1/sessions/${c.sid}/b3/device-report`, body).catch(() => {});
  const perm = async n => {
    try {
      return (await navigator.permissions.query({ name: n })).state;
    } catch {
      return 'unknown';
    }
  };
  const snapshot = async gumError => {
    let cameras = 0,
      mics = 0;
    try {
      const ds = await navigator.mediaDevices.enumerateDevices();
      cameras = ds.filter(d => d.kind === 'videoinput').length;
      mics = ds.filter(d => d.kind === 'audioinput').length;
    } catch {}
    await post({
      cameras,
      mics,
      camPerm: await perm('camera'),
      micPerm: await perm('microphone'),
      ...(gumError ? { gumError: String(gumError).slice(0, 40) } : {}),
    });
  };
  snapshot();
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia && !md.__b3wrapped) {
    const orig = md.getUserMedia.bind(md);
    md.__b3wrapped = true;
    md.getUserMedia = async (...a) => {
      try {
        return await orig(...a);
      } catch (e) {
        snapshot(e.name || 'Error');
        throw e;
      }
    };
  }
  return {};
}
