// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, MediaCue, SceneCue } from '../shared/types';
import type { EntertainmentPreferences, EntertainmentSignal } from '../shared/entertainment';
import { AwayWatcher } from './away-watcher';
import { DesktopQuietWatcher } from './desktop-quiet';
import { ForegroundWatcher } from './foreground-watcher';
import { MediaWatcher } from './media-watcher';
import { QuietWindows, type QuietSources } from './quiet-windows';
import type { WatcherBus } from './watchers/bus';

type Options = Pick<QuietSources, 'pet' | 'petArea' | 'panels' | 'physicalPoint' | 'publish' | 'syncTimer'> & {
  power: Electron.PowerMonitor;
  preferences: () => LunaSettings['watchers'];
  entertainmentPreferences?: () => EntertainmentPreferences;
  entertainment?: (value: EntertainmentSignal) => void;
  mediaCue: (cue: MediaCue) => void;
  sceneCue: (cue: SceneCue) => void;
  updateTray: () => void;
};

// Desktop observations have their own lifecycle. Only the pet sees the
// transient signals; neither the activity feed nor work watchers receive them.
export function createDesktopSensing(options: Options) {
  const { power, preferences, pet, panels, physicalPoint, publish } = options;
  const unavailable = { foreground: false, media: false };
  const status = (source: keyof typeof unavailable) => (value: boolean) => {
    unavailable[source] = value;
    options.updateTray();
  };
  let entertainment: EntertainmentSignal = { game: false, music: false, video: false };
  function update(next: EntertainmentSignal) {
    if (next.music === entertainment.music && next.video === entertainment.video &&
        next.game === entertainment.game && next.gameName === entertainment.gameName &&
        next.metadata?.scene === entertainment.metadata?.scene && next.metadata?.title === entertainment.metadata?.title &&
        next.metadata?.artist === entertainment.metadata?.artist) return;
    entertainment = next;
    options.entertainment?.(next);
  }
  const media = new MediaWatcher(preferences, options.mediaCue, status('media'), undefined,
    options.entertainmentPreferences, ({ music, video, metadata }) => {
      const { game, gameName } = entertainment;
      update({ game, music, video, ...(gameName && { gameName }), ...(metadata && { metadata }) });
    });
  const away = new AwayWatcher(power, preferences, state => windows.setAway(state));
  const foreground = new ForegroundWatcher(preferences, () => windows.refresh(), status('foreground'), options.sceneCue,
    undefined, options.entertainmentPreferences, (game, gameName) => {
      const { music, video, metadata } = entertainment;
      update({ game, music, video, ...(game && gameName && { gameName }), ...(metadata && { metadata }) });
    });
  foreground.setScenePaused(true); // Wait for the first visible, non-quiet pet.
  const system = new DesktopQuietWatcher(power, preferences, snapshot => {
    foreground.setPaused(snapshot.locked || snapshot.suspended);
    windows.refresh();
  });
  const windows = new QuietWindows({
    system: () => system.snapshot, foreground, pet, petArea: options.petArea, panels,
    physicalPoint, publish, syncTimer: options.syncTimer,
    quietSchedule: () => {
      const p = preferences();
      return {
        enabled: p.quietScheduleEnabled === true,
        start: p.quietScheduleStart ?? '01:00',
        end: p.quietScheduleEnd ?? '07:00',
      };
    },
    setAwayPaused: paused => away.setPaused(paused),
    setGamePaused: paused => foreground.setGamePaused(paused),
    setCompanionshipPaused: paused => {
      foreground.setScenePaused(paused);
      media.setPaused(paused);
    },
  });

  return {
    windows, unavailable,
    get entertainment() { return entertainment; },
    start(bus: WatcherBus) {
      bus.register(system);
      bus.register(foreground);
      windows.start();
      bus.register(away);
      bus.register(media);
    },
    reconfigure() {
      system.reconfigure();
      foreground.reconfigure();
      away.reconfigure();
      media.reconfigure();
    },
  };
}
