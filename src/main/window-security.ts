// SPDX-License-Identifier: MPL-2.0
import { pathToFileURL } from 'node:url';
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent, Session, WebContents } from 'electron';

type IpcEvent = IpcMainEvent | IpcMainInvokeEvent;
const documents = new WeakMap<WebContents, string>();

// Only the main process chooses a document and its role. Never accept a
// renderer-supplied page, query, URL prefix or a packaged dev-server override.
export function developmentServer(packaged: boolean, value?: string): string | undefined {
  const raw = value?.trim();
  if (packaged || !raw || !/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}\/?$/i.test(raw)) return;
  try { return new URL(raw).href; } catch { return; }
}

export function restrictBrowserPermissions(session: Session) {
  // Existing chat/code copy buttons use sanitized text. Clipboard images
  // and screenshots go through dedicated IPC handlers, never web permissions.
  function canCopy(wc: WebContents | null, permission: string) {
    if (!wc || wc.isDestroyed() || permission !== 'clipboard-sanitized-write') return false;
    const url = documents.get(wc);
    return !!url && (url.endsWith('?panel=chat') || url.endsWith('?detachedPanels=1')) &&
      wc.mainFrame?.url?.split('#', 1)[0] === url;
  }
  session.setPermissionCheckHandler((wc, permission) => canCopy(wc, permission));
  session.setPermissionRequestHandler((wc, permission, answer) => answer(canCopy(wc, permission)));
}

export function loadAppWindow(win: BrowserWindow, rendererFile: string, devServerUrl: string | undefined,
  query: Record<string, string>) {
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', event => event.preventDefault());
  wc.on('will-frame-navigate', event => event.preventDefault());
  wc.on('will-redirect', event => event.preventDefault());
  wc.on('will-attach-webview', event => event.preventDefault());
  const server = developmentServer(false, devServerUrl);
  const url = server ? new URL(server) : pathToFileURL(rendererFile);
  url.search = new URLSearchParams(query).toString();
  documents.set(wc, url.href);
  if (server) void win.loadURL(url.href);
  else void win.loadFile(rendererFile, { query });
}

export function fromAppWindow(event: IpcEvent, win: BrowserWindow | null | undefined): boolean {
  if (!win || win.isDestroyed() || event.sender !== win.webContents || event.sender.isDestroyed()) return false;
  const frame = event.senderFrame;
  return !!frame && frame === event.sender.mainFrame && documents.get(event.sender) === frame.url.split('#', 1)[0];
}
