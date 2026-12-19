// MAU Business College Live Class portal SDK (vanilla JS, no dependencies). Mounts the live class in an iframe and hands it a sign-in token by postMessage.
// The token must come from YOUR portal server (see server-token.ts), never from the browser holding the integration key.
export function mountMeasurLive(
  container,
  { baseUrl, sessionId, getToken, onReady, onError, height = '85vh' },
) {
  const origin = new URL(baseUrl).origin;
  const frame = document.createElement('iframe');
  frame.src = origin + '/#/' + (sessionId ? 'class/' + encodeURIComponent(sessionId) : '');
  frame.title = 'Live class';
  frame.allow = 'camera; microphone; display-capture; fullscreen';
  frame.style.cssText = `width:100%;height:${height};border:0`;
  let sent = false;
  const send = async () => {
    if (sent) return;
    try {
      const token = await getToken();
      frame.contentWindow.postMessage({ type: 'measur.auth', token, sessionId }, origin);
      sent = true;
      onReady?.();
    } catch (e) {
      onError?.(e);
    }
  };
  const onMsg = e => {
    if (e.origin === origin && e.source === frame.contentWindow && e.data?.type === 'measur.ready') send();
  };
  window.addEventListener('message', onMsg);
  container.appendChild(frame);
  return {
    frame,
    destroy() {
      window.removeEventListener('message', onMsg);
      frame.remove();
    },
  };
}
export class MeasurLiveElement extends HTMLElement {
  connectedCallback() {
    const getToken = this.getToken;
    if (typeof getToken !== 'function') {
      this.textContent = 'Set element.getToken = async () => token';
      return;
    }
    this.handle = mountMeasurLive(this, {
      baseUrl: this.getAttribute('base-url'),
      sessionId: this.getAttribute('session-id') || undefined,
      getToken,
    });
  }
  disconnectedCallback() {
    this.handle?.destroy();
  }
}
if (typeof customElements !== 'undefined' && !customElements.get('measur-live-class'))
  customElements.define('measur-live-class', MeasurLiveElement);
