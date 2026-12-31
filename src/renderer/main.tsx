// SPDX-License-Identifier: MPL-2.0
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import './styles/manor-art.css';
import type { Sheet } from '../motion/pose-sheet';
import type { PanelKind } from '../shared/types';

function activeArt() {
  const data = document.getElementById('pose-registry')?.textContent;
  if (!data) return {};
  try { return registeredArt(data); }
  catch { return {}; } // A damaged registry must still mount the usable static actor.
}

function registeredArt(data: string) {
  const { items, active, effects, expressions, asahi } = JSON.parse(data);
  const source = items?.[active?.idle]?.src;
  if (typeof source !== 'string' || !source.trim() || !items[active.holding] || !items[active.reactions]) return {};
  const sheet: Sheet = { ...items[active.holding], standing: items[active.standing],
    seated: items[active.seated], cross: items[active.cross], reactions: items[active.reactions],
    effects, expressions, asahi };
  const gestures = items[active.reactions];
  const furniture = items[active.furniture];
  return { source, sheet, loadFurniture: furniture ? async () =>
    (await import('../motion/furniture-art')).loadFurniture({ ...furniture, idle: source,
      tea: gestures.tea, bare: gestures.cels.bare.src, expressions }) : undefined };
}

const params = new URLSearchParams(window.location.search);
const overlayParam = params.get('overlay');
const panelParam = params.get('panel');
const floatingTimer = params.get('floatingTimer') === '1';
const panel: PanelKind | null =
  panelParam === 'chat' || panelParam === 'status' || panelParam === 'settings' ? panelParam : null;

// Detached windows have no actor. Keep the motion engine and the pose
// registry out of their initialization, including the fallback inline UI.
async function mount() {
  for (const key of ['manor-idle', 'manor-music']) {
    const asset = document.querySelector<HTMLMetaElement>('meta[name="' + key + '"]');
    if (asset) document.documentElement.style.setProperty('--' + key + '-art',
      'url("' + new URL(asset.content, document.baseURI).href + '")');
  }
  const root = createRoot(document.getElementById('root')!);
  if (overlayParam === 'asahi-toss') {
    const data = document.getElementById('pose-registry')?.textContent;
    const asahi = data ? JSON.parse(data).asahi : undefined;
    const { AsahiTossOverlay } = await import('./AsahiTossOverlay');
    root.render(<StrictMode><AsahiTossOverlay asahi={asahi} /></StrictMode>);
    return;
  }
  if (floatingTimer) {
    const { FloatingTimerApp } = await import('./FloatingTimerApp');
    root.render(<StrictMode><FloatingTimerApp /></StrictMode>);
    return;
  }
  if (panel) {
    document.body.classList.add('luna-detached-panel');
    const { DetachedPanelApp } = await import('./DetachedPanelApp');
    root.render(<StrictMode><DetachedPanelApp panel={panel} /></StrictMode>);
    return;
  }
  const { App } = await import('./App');
  const { source, sheet, loadFurniture } = activeArt();
  const detachedPanels = params.get('detachedPanels') === '1';
  root.render(
    <StrictMode>
      <App motionSource={source} sheet={sheet} detachedPanels={detachedPanels}
        loadFurniture={loadFurniture} />
    </StrictMode>,
  );
}

void mount();
