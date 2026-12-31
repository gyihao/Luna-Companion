// SPDX-License-Identifier: MPL-2.0
import { EventEmitter } from 'node:events';
import type { WatcherEvent } from '../../shared/types';

export interface LunaWatcher {
  readonly id: string;
  start(): void;
  stop(): void;
}

export class WatcherBus extends EventEmitter {
  private readonly watchers = new Map<string, LunaWatcher>();

  register(watcher: LunaWatcher): void {
    if (this.watchers.has(watcher.id)) {
      this.watchers.get(watcher.id)?.stop();
    }
    this.watchers.set(watcher.id, watcher);
    watcher.start();
  }

  publish(event: WatcherEvent): void {
    this.emit('event', event);
  }

  onEvent(listener: (event: WatcherEvent) => void): () => void {
    this.on('event', listener);
    return () => this.off('event', listener);
  }

  stopAll(): void {
    for (const watcher of this.watchers.values()) {
      watcher.stop();
    }
    this.watchers.clear();
  }
}
