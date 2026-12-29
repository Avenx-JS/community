import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { Api } from '../api/generated/api';
import { pushSubscriptionsList } from '../api/generated/fn/notifications/push-subscriptions-list';
import { pushSubscriptionsRegister } from '../api/generated/fn/notifications/push-subscriptions-register';
import { pushSubscriptionsRemove } from '../api/generated/fn/notifications/push-subscriptions-remove';
import {
  CreatePushSubscriptionDto,
  PushSubscriptionListResponse,
  PushSubscriptionResponse,
} from '../api/generated/models';

export type PushSupportState = 'unsupported' | 'insecure' | 'ready';

export type PushPermissionState = 'default' | 'granted' | 'denied';

export interface PushBrowserState {
  readonly support: PushSupportState;
  readonly permission: PushPermissionState;
  readonly subscribed: boolean;
}

const SERVICE_WORKER_URL = '/push-sw.js';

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
  private readonly document = inject(DOCUMENT);
  private readonly inBrowser = isPlatformBrowser(inject(PLATFORM_ID));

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
    const support = this.supportState();
    const view = this.view;
    if (support !== 'ready' || !view) {
      return { support, permission: 'default', subscribed: false };
    }
    const permission = view.Notification.permission;
    const registration = await view.navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
    const existing = registration ? await registration.pushManager.getSubscription() : null;
    return {
      support,
      permission,
      subscribed: existing !== null,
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

    return this.api.invoke(pushSubscriptionsRegister, {
      body: toSubscriptionDto(subscription),
    });
  }

  /**
   * Unsubscribes this browser's PushSubscription and removes the server record
   * when its ID is known.
   */
  async unsubscribeCurrentBrowser(knownSubscriptionId: string | null): Promise<void> {
    const view = this.view;
    if (this.supportState() === 'ready' && view) {
      const registration = await view.navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
      const existing = registration ? await registration.pushManager.getSubscription() : null;
      if (existing) {
        await existing.unsubscribe();
      }
    }
    if (knownSubscriptionId) {
      await this.api.invoke(pushSubscriptionsRemove, { id: knownSubscriptionId });
    }
  }

  removeSubscription(id: string): Promise<void> {
    return this.api.invoke(pushSubscriptionsRemove, { id });
  }
}
