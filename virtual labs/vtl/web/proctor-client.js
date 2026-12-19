// Exam-page integrity client for VTL (service AUT-303). Collects window/clipboard/camera signals and sends only metrics, never video or key content.
// Usage: const p = new ProctorClient({ send: (events) => fetch(...), camera: true }); p.start(); ... p.stop();
export class ProctorClient {
  constructor({
    send,
    doc = globalThis.document,
    win = globalThis.window,
    now = () => Date.now(),
    heartbeatMs = 10000,
    flushMs = 3000,
    camera = false,
    cameraEveryMs = 5000,
  } = {}) {
    this.send = send;
    this.doc = doc;
    this.win = win;
    this.now = now;
    this.hbMs = heartbeatMs;
    this.flushMs = flushMs;
    this.camera = camera;
    this.camMs = cameraEveryMs;
    this.q = [];
    this.t0 = null;
    this.timers = [];
    this.off = [];
    this.lastInput = null;
    this.devtools = false;
  }
  get ms() {
    return this.now() - this.t0;
  }
  push(t, d) {
    this.q.push(d === undefined ? { t, ms: this.ms } : { t, ms: this.ms, d });
  }
  on(target, type, fn, opts) {
    target?.addEventListener?.(type, fn, opts);
    this.off.push(() => target?.removeEventListener?.(type, fn, opts));
  }
  start() {
    this.t0 = this.now();
    const d = this.doc,
      w = this.win;
    this.on(w, "blur", () => this.push("blur"));
    this.on(w, "focus", () => this.push("focus"));
    this.on(d, "visibilitychange", () =>
      this.push(d.visibilityState === "hidden" ? "hidden" : "visible"),
    );
    this.on(d, "fullscreenchange", () => this.push(d.fullscreenElement ? "fs-enter" : "fs-exit"));
    this.on(d, "paste", (e) =>
      this.push("paste", { len: String(e.clipboardData?.getData?.("text") ?? "").length }),
    );
    this.on(d, "copy", () => this.push("copy"));
    this.on(d, "cut", () => this.push("cut"));
    this.on(d, "contextmenu", () => this.push("ctx"));
    this.on(w, "resize", () => {
      this.push("resize", { w: w.innerWidth, h: w.innerHeight });
      this.checkDevtools();
    });
    this.on(d, "input", (e) => {
      const n = this.now(),
        len = String(e.data ?? "").length || (e.inputType === "insertFromPaste" ? 100 : 1);
      if (this.lastInput && n - this.lastInput.t < 1500) {
        this.lastInput.chars += len;
        if (this.lastInput.chars >= 60) {
          this.push("input", { chars: this.lastInput.chars, ms: n - this.lastInput.t0 });
          this.lastInput = null;
        }
      } else this.lastInput = { t: n, t0: n, chars: len };
      if (this.lastInput) this.lastInput.t = n;
    });
    this.timers.push(
      setInterval(() => {
        this.push("hb");
        this.checkDevtools();
      }, this.hbMs),
      setInterval(() => this.flush(), this.flushMs),
    );
    if (this.camera) this.startCamera();
  }
  checkDevtools() {
    const w = this.win;
    if (!w?.outerWidth) return;
    const open = w.outerWidth - w.innerWidth > 200 || w.outerHeight - w.innerHeight > 200;
    if (open !== this.devtools) {
      this.devtools = open;
      this.push("devtools", { open });
    }
  }
  async startCamera() {
    try {
      const s = await this.win.navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240 },
      });
      this.stream = s;
      s.getVideoTracks()[0].addEventListener("ended", () => this.push("cam-lost"));
      const v = this.doc.createElement("video");
      v.srcObject = s;
      v.muted = true;
      await v.play();
      const c = this.doc.createElement("canvas");
      c.width = 160;
      c.height = 120;
      const x = c.getContext("2d", { willReadFrequently: true }),
        fd = this.win.FaceDetector
          ? new this.win.FaceDetector({ fastMode: true, maxDetectedFaces: 4 })
          : null;
      this.timers.push(
        setInterval(async () => {
          x.drawImage(v, 0, 0, 160, 120);
          const px = x.getImageData(0, 0, 160, 120).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 16) sum += (px[i] + px[i + 1] + px[i + 2]) / 765;
          const brightness = sum / (px.length / 16);
          let faces = null;
          if (fd) {
            try {
              faces = (await fd.detect(c)).length;
            } catch {
              faces = null;
            }
          }
          this.push(
            "cam",
            faces === null
              ? { brightness: +brightness.toFixed(3) }
              : { faces, brightness: +brightness.toFixed(3) },
          );
        }, this.camMs),
      );
    } catch {
      this.push("cam-denied");
    }
  }
  async flush() {
    if (!this.q.length) return;
    const batch = this.q.splice(0, 400);
    try {
      await this.send(batch);
    } catch {
      this.q.unshift(...batch);
    }
  }
  async stop() {
    this.timers.forEach(clearInterval);
    this.off.forEach((f) => f());
    this.stream?.getTracks?.().forEach((t) => t.stop());
    await this.flush();
  }
}
