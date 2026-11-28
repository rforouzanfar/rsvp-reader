/**
 * Platform glue: the native iOS/Android shells (Capacitor) and the
 * installable web app (service worker). Everything degrades to a no-op
 * where unsupported.
 */
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { KeepAwake } from '@capacitor-community/keep-awake';

export const isNativeApp = Capacitor.isNativePlatform();

let wantAwake = false;
let awakeQueue: Promise<void> = Promise.resolve();

/**
 * Keeps the screen from dimming or locking while words are playing; nobody
 * touches the screen during RSVP, so phones would otherwise lock mid-read.
 */
export function setKeepAwake(on: boolean): void {
  if (on === wantAwake) return;
  wantAwake = on;
  awakeQueue = awakeQueue
    .then(() => (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()))
    .catch(() => {
      // Wake Lock API unavailable or refused (e.g. low battery); reading
      // still works, the screen may just dim.
    });
}

export interface NativeHandlers {
  /** Android hardware/gesture back. */
  onBack(canGoBack: boolean): void;
  /** App moved to the background. */
  onPause(): void;
  /** App came back to the foreground. */
  onResume(): void;
}

export function initNative(handlers: NativeHandlers): void {
  if (!isNativeApp) return;
  void App.addListener('backButton', ({ canGoBack }) => handlers.onBack(canGoBack));
  void App.addListener('pause', () => handlers.onPause());
  void App.addListener('resume', () => handlers.onResume());
}

export function exitApp(): void {
  if (isNativeApp) void App.exitApp();
}

/** Registers the offline service worker for the hosted web app. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || isNativeApp || !('serviceWorker' in navigator)) return;
  const register = () =>
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker not registered:', err));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
