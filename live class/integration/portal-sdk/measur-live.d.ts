export interface MountOptions {
  baseUrl: string;
  sessionId?: string;
  getToken: () => Promise<string>;
  onReady?: () => void;
  onError?: (e: unknown) => void;
  height?: string;
}
export interface MountHandle {
  frame: HTMLIFrameElement;
  destroy(): void;
}
export function mountMeasurLive(container: HTMLElement, opts: MountOptions): MountHandle;
export class MeasurLiveElement extends HTMLElement {
  getToken?: () => Promise<string>;
}
