import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, DOCUMENT, inject, Injectable, PLATFORM_ID } from '@angular/core';
import type { ActiveSession } from './session';

export type TabMessage =
  /** A new tab asks whether another one is signed in. */
  { type: 'request' } | { type: 'signed-in'; session: ActiveSession } | { type: 'signed-out' };

/** The other tabs of this browser. Messages reach pages of this origin only and are not stored. */
@Injectable({ providedIn: 'root' })
export class Tabs {
  private readonly channel =
    isPlatformBrowser(inject(PLATFORM_ID)) && 'BroadcastChannel' in globalThis
      ? // Only here: on the server it would connect the visitors with each other.
        // eslint-disable-next-line no-restricted-globals
        new BroadcastChannel('session')
      : null;
  // Missing over HTTP, despite its type.
  private readonly locks = inject(DOCUMENT).defaultView?.navigator.locks;
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.channel?.close());
  }

  post(message: TabMessage): void {
    this.channel?.postMessage(message);
  }

  listen(listener: (message: TabMessage) => void): void {
    this.channel?.addEventListener('message', (event: MessageEvent<TabMessage>) =>
      listener(event.data),
    );
  }

  /** Runs one action at a time across all tabs. */
  async exclusive(action: () => Promise<void>): Promise<void> {
    // Browsers offer locks only over HTTPS and on localhost. Elsewhere, such as
    // a LAN address in development, only this tab is coordinated.
    if (this.locks) {
      await this.locks.request('session', action);
      return;
    }
    const result = this.queue.then(action);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
