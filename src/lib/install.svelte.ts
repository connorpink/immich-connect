import { isTouch } from './viewport.ts';

/** Chrome's install event. Not in TypeScript's own types because Safari and Firefox lack it. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

const DISMISSED = 'connect.installDismissed';

/** Offers to add Connect to the home screen, on phones that can and have not yet. */
class Install {
  /** How to install here: through a button, or by hand on iOS. Null when there is nothing to offer. */
  way = $state<'button' | 'by-hand' | null>(null);
  private event: InstallPrompt | null = null;

  /** Call once, early: the browser offers this only once per page. */
  listen() {
    if (!isTouch() || !window.isSecureContext || localStorage.getItem(DISMISSED)) return;
    // Only Safari on iOS has this property. It is false until opened from the home screen.
    if ('standalone' in navigator && !navigator.standalone) this.way = 'by-hand';
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.event = event as InstallPrompt;
      this.way = 'button';
    });
    window.addEventListener('appinstalled', () => (this.way = null));
  }

  async start() {
    await this.event?.prompt();
    // Each event works once.
    this.way = null;
  }

  dismiss() {
    localStorage.setItem(DISMISSED, 'yes');
    this.way = null;
  }
}

export const install = new Install();
