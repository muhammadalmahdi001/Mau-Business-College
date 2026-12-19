// Polling that pauses while the tab is hidden, backs off after errors, and stops with its scope.
export function poller(fn, ms, { immediate = true, maxBackoff = 60000 } = {}) {
  let timer = null,
    stopped = false,
    delay = ms,
    running = false;
  const tick = async () => {
    if (stopped) return;
    if (document.hidden || running) {
      timer = setTimeout(tick, delay);
      return;
    }
    running = true;
    try {
      await fn();
      delay = ms;
    } catch {
      delay = Math.min(maxBackoff, delay * 2);
    }
    running = false;
    if (!stopped) timer = setTimeout(tick, delay);
  };
  const onVisible = () => {
    if (!document.hidden && !stopped) {
      clearTimeout(timer);
      tick();
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  if (immediate) tick();
  else timer = setTimeout(tick, delay);
  return {
    now() {
      clearTimeout(timer);
      return tick();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
