declare module "@novnc/novnc" {
  export default class RFB {
    constructor(target: HTMLElement, url: string, options?: { credentials?: { password?: string }; wsProtocols?: string[] });
    scaleViewport: boolean;
    resizeSession: boolean;
    clipViewport: boolean;
    viewOnly: boolean;
    focusOnClick: boolean;
    disconnect(): void;
    sendCredentials(credentials: { password?: string; username?: string }): void;
    clipboardPasteFrom(text: string): void;
    addEventListener(type: string, listener: (ev: CustomEvent<Record<string, unknown>>) => void): void;
    removeEventListener(type: string, listener: (ev: CustomEvent<Record<string, unknown>>) => void): void;
  }
}
