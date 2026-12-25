import { api, RequestError } from './api.ts';

/** Set until turned off or logged out. After a login that merely expired, they come back on. */
const WANTED = 'connect.notifications';
const DISMISSED = 'connect.notificationsDismissed';

/** Notifications on this device. Each device has its own choice. */
class Notifications {
  /** blocked: refused in the browser or phone, which only its own settings can undo. */
  state = $state<'unsupported' | 'off' | 'on' | 'blocked'>('unsupported');
  /** Whether to suggest turning them on. */
  suggest = $state(false);
  busy = $state(false);

  /** Call when signed in. On iOS, only an app opened from the home screen supports this. */
  async start() {
    if (!('PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator))
      return;
    if (Notification.permission === 'denied') {
      this.state = 'blocked';
      return;
    }
    this.state = 'off';
    if (Notification.permission === 'granted' && localStorage.getItem(WANTED))
      // Repeated on every start, since browsers sometimes replace the registration.
      await this.register();
    this.suggest = this.state === 'off' && !localStorage.getItem(DISMISSED);
  }

  /** Must be called from a click: browsers ignore the question otherwise. */
  async turnOn() {
    this.busy = true;
    try {
      const answer = await Notification.requestPermission();
      if (answer === 'denied') this.state = 'blocked';
      if (answer !== 'granted') return;
      await this.register();
      localStorage.setItem(WANTED, 'yes');
      this.suggest = false;
    } finally {
      this.busy = false;
    }
  }

  async turnOff() {
    this.busy = true;
    try {
      await api.unsubscribePush();
      await this.forget();
    } finally {
      this.busy = false;
    }
  }

  dismiss() {
    localStorage.setItem(DISMISSED, 'yes');
    this.suggest = false;
  }

  /** Leaves nothing behind for the next person on this device. The server forgets it by itself. */
  async forget() {
    localStorage.removeItem(WANTED);
    if (this.state === 'unsupported') return;
    if (this.state === 'on') this.state = 'off';
    const registration = await navigator.serviceWorker.getRegistration();
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
    await this.clear();
  }

  /** Removes notifications that were not tapped: about one chat, or all. */
  async clear(conversationId?: string) {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    // Missing in browsers without notifications, such as Safari outside the home screen.
    const shown = await registration?.getNotifications?.(
      conversationId ? { tag: conversationId } : undefined,
    );
    for (const notification of shown ?? []) notification.close();
    if (!conversationId) this.showCount(0);
  }

  /** The number on the app's icon, where the phone supports it. */
  showCount(unread: number) {
    if (!('setAppBadge' in navigator)) return;
    navigator.setAppBadge(unread).catch(() => {});
  }

  private async register() {
    const { pushManager } = await navigator.serviceWorker.ready;
    const publicKey = await api.pushKey();
    let subscription = await pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    try {
      subscription ??= await pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
    } catch {
      throw new RequestError('This device could not register for notifications. Try again later.');
    }
    await api.subscribePush(subscription.toJSON());
    this.state = 'on';
  }
}

function sameKey(current: ArrayBuffer | null, publicKey: string): boolean {
  if (!current) return false;
  const text = btoa(String.fromCharCode(...new Uint8Array(current)));
  return text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === publicKey;
}

export const notifications = new Notifications();
