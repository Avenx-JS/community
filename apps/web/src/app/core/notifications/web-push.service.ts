import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, effect, inject, Injectable, PLATFORM_ID, untracked } from '@angular/core';
import { Api } from '../api/generated/api';
import { pushSubscriptionsList } from '../api/generated/fn/notifications/push-subscriptions-list';
import { pushSubscriptionsRegister } from '../api/generated/fn/notifications/push-subscriptions-register';
import { pushSubscriptionsRemove } from '../api/generated/fn/notifications/push-subscriptions-remove';
import {
  CreatePushSubscriptionDto,
  PushSubscriptionListResponse,
  PushSubscriptionResponse,
} from '../api/generated/models';
import { Session } from '../auth/session';
import { failureOf } from '../errors/api-error';

export type PushSupportState = 'unsupported' | 'insecure' | 'ready';

export type PushPermissionState = 'default' | 'granted' | 'denied';

export interface PushBrowserState {
  readonly support: PushSupportState;
  readonly permission: PushPermissionState;
  /** Whether this browser has a subscription of the signed-in account. */
  readonly subscribed: boolean;
  /** The ID of its record at the API; null if not subscribed. */
  readonly subscriptionId: string | null;
}

/**
 * Whose subscription this browser has. The browser does not know the account,
 * and the API never returns the endpoint, so neither can tell on its own.
 */
interface SubscriptionOwner {
  readonly id: string;
  readonly userId: string;
  readonly endpoint: string;
}

const SERVICE_WORKER_URL = '/push-sw.js';
const STORAGE_KEY = 'push-subscription';

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toSubscriptionDto(subscription: PushSubscription): CreatePushSubscriptionDto {
  const json = subscription.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.['p256dh'];
  const auth = json.keys?.['auth'];
  if (!endpoint || !p256dh || !auth) {
    throw new Error('The browser returned an incomplete push subscription.');
  }
  const dto: CreatePushSubscriptionDto = {
    endpoint,
    keys: { p256dh, auth },
  };
  if (typeof json.expirationTime === 'number' && Number.isFinite(json.expirationTime)) {
    dto.expirationTime = Math.floor(json.expirationTime);
  } else if (json.expirationTime === null) {
    dto.expirationTime = null;
  }
  return dto;
}

/**
 * Explicit opt-in Web Push client. Never calls Notification.requestPermission()
 * except inside `subscribe()`, which must be triggered by a user gesture.
 */
@Injectable({ providedIn: 'root' })
export class WebPushService {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly document = inject(DOCUMENT);
  private readonly inBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Used while storage is blocked, until the page is reloaded. */
  private ownerInMemory: SubscriptionOwner | null = null;

  /** What `settleLeftover` is doing for the account that has just signed in. */
  private settling: Promise<void> = Promise.resolve();

  constructor() {
    // While nobody is signed in, the API pushes nothing to this browser.
    effect(() => {
      const user = this.session.user();
      if (user) {
        untracked(() => {
          this.settling = this.settleLeftover(user.id);
        });
      }
    });
  }

  private get view(): (Window & typeof globalThis) | null {
    return this.inBrowser ? (this.document.defaultView ?? null) : null;
  }

  supportState(): PushSupportState {
    const view = this.view;
    if (!view) {
      return 'unsupported';
    }
    if (!view.isSecureContext) {
      return 'insecure';
    }
    if (!('Notification' in view) || !('PushManager' in view) || !view.navigator.serviceWorker) {
      return 'unsupported';
    }
    return 'ready';
  }

  async browserState(): Promise<PushBrowserState> {
    await this.settling;
    const support = this.supportState();
    const view = this.view;
    if (support !== 'ready' || !view) {
      return { support, permission: 'default', subscribed: false, subscriptionId: null };
    }
    const permission = view.Notification.permission;
    const own = this.ownedBy(await this.browserSubscription());
    return {
      support,
      permission,
      subscribed: own !== null,
      subscriptionId: own?.id ?? null,
    };
  }

  listSubscriptions(): Promise<PushSubscriptionListResponse> {
    return this.api.invoke(pushSubscriptionsList);
  }

  /**
   * Requests notification permission (if still `'default'`), registers the
   * service worker, subscribes via PushManager, and saves the subscription.
   * Returns `null` when the user declines permission.
   */
  async subscribe(publicKey: string): Promise<PushSubscriptionResponse | null> {
    const view = this.view;
    if (this.supportState() !== 'ready' || !view) {
      throw new Error('Browser notifications are not supported here.');
    }
    const permission =
      view.Notification.permission === 'default'
        ? await view.Notification.requestPermission()
        : view.Notification.permission;
    if (permission !== 'granted') {
      return null;
    }

    const registration = await view.navigator.serviceWorker.register(SERVICE_WORKER_URL);
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeBase64Url(publicKey),
      }));

    // Moves the record to this account if the browser was registered under
    // another one.
    const body = toSubscriptionDto(subscription);
    const userId = this.session.user()?.id;
    const saved = await this.api.invoke(pushSubscriptionsRegister, { body });
    if (userId) {
      this.rememberOwner({ id: saved.id, userId, endpoint: body.endpoint });
    }
    return saved;
  }

  /**
   * Removes the record at the API and unsubscribes this browser. In this order:
   * if the API cannot be reached, nothing has changed.
   */
  async unsubscribeCurrentBrowser(): Promise<void> {
    const existing = await this.browserSubscription();
    const own = this.ownedBy(existing);
    if (own) {
      try {
        await this.api.invoke(pushSubscriptionsRemove, { id: own.id });
      } catch (error) {
        // Removed already, such as from another browser.
        if (failureOf(error).kind !== 'not-found') {
          throw error;
        }
      }
    }
    await existing?.unsubscribe();
    this.rememberOwner(null);
  }

  /** Removes any browser of the account; this one is unsubscribed too. */
  async removeSubscription(id: string): Promise<void> {
    if (this.ownedBy(await this.browserSubscription())?.id === id) {
      return this.unsubscribeCurrentBrowser();
    }
    return this.api.invoke(pushSubscriptionsRemove, { id });
  }

  /**
   * Call before signing out, while the session is still valid: the next person
   * at this browser must not get the notifications of this account. Never
   * rejects, because it must not keep anyone from signing out. One of the two
   * steps is enough to stop the notifications.
   */
  async releaseBrowser(): Promise<void> {
    const existing = await this.browserSubscription().catch(() => null);
    const own = this.ownedBy(existing);
    await existing?.unsubscribe().catch(() => false);
    if (own) {
      await this.api.invoke(pushSubscriptionsRemove, { id: own.id }).catch(() => undefined);
    }
    this.rememberOwner(null);
  }

  /**
   * Deals with a subscription that outlived the session it was registered with.
   * The API has paused it. If the same account is back, it goes on without
   * asking again; if someone else has signed in, or the record was removed
   * meanwhile, this browser is unsubscribed.
   */
  private async settleLeftover(userId: string): Promise<void> {
    try {
      const existing = await this.browserSubscription();
      const owner = this.recallOwner();
      if (!owner || this.session.user()?.id !== userId) {
        return;
      }
      if (owner.userId !== userId) {
        await this.forget(existing);
        return;
      }
      if (!existing || !this.ownedBy(existing)) {
        return;
      }
      const { items } = await this.listSubscriptions();
      if (this.ownedBy(existing)?.id !== owner.id) {
        return; // Changed meanwhile, such as by signing out.
      }
      const record = items.find(({ id }) => id === owner.id);
      if (!record) {
        await this.forget(existing);
      } else if (!record.current) {
        await this.api.invoke(pushSubscriptionsRegister, { body: toSubscriptionDto(existing) });
      }
    } catch {
      // Tried again on the next page load or sign-in.
    }
  }

  private async forget(subscription: PushSubscription | null): Promise<void> {
    if ((await subscription?.unsubscribe()) !== false) {
      this.rememberOwner(null);
    }
  }

  private async browserSubscription(): Promise<PushSubscription | null> {
    const view = this.view;
    if (this.supportState() !== 'ready' || !view) {
      return null;
    }
    const registration = await view.navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
    return registration ? registration.pushManager.getSubscription() : null;
  }

  /** The owner of the subscription if that is the signed-in account, or null. */
  private ownedBy(subscription: PushSubscription | null): SubscriptionOwner | null {
    const owner = this.recallOwner();
    return subscription &&
      owner?.endpoint === subscription.endpoint &&
      owner.userId === this.session.user()?.id
      ? owner
      : null;
  }

  private rememberOwner(owner: SubscriptionOwner | null): void {
    this.ownerInMemory = owner;
    try {
      const storage = this.view?.localStorage;
      if (owner) {
        storage?.setItem(STORAGE_KEY, JSON.stringify(owner));
      } else {
        storage?.removeItem(STORAGE_KEY);
      }
    } catch {
      // Storage is blocked: ownerInMemory has to do.
    }
  }

  private recallOwner(): SubscriptionOwner | null {
    try {
      const stored = this.view?.localStorage.getItem(STORAGE_KEY);
      return stored ? (JSON.parse(stored) as SubscriptionOwner) : this.ownerInMemory;
    } catch {
      return this.ownerInMemory;
    }
  }
}
