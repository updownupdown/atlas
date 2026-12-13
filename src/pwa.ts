import { registerSW } from 'virtual:pwa-register';
import { useSyncExternalStore } from 'react';

/**
 * Service worker updates. The app checks on launch and shows a quiet notice
 * when a new version is ready. Settings has a button that checks right away
 * and reloads when it finds one.
 */

let reg: ServiceWorkerRegistration | undefined;
let ready = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

const updateSW = import.meta.env.PROD
  ? registerSW({
      immediate: true,
      onNeedRefresh() {
        ready = true;
        emit();
      },
      onRegisteredSW(_url, r) {
        reg = r;
        // check again when the app comes back to the foreground
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') r?.update().catch(() => {});
        });
      },
    })
  : undefined;

export function useUpdateReady() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => ready,
  );
}

let reloading = false;
function reloadOnce() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

export function applyUpdate() {
  const waiting = reg?.waiting;
  if (waiting && 'serviceWorker' in navigator) {
    // Tell the waiting worker to take over, then reload once it does.
    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(reloadOnce, 4000);
    return;
  }
  if (updateSW) {
    updateSW(true);
    setTimeout(reloadOnce, 4000);
  } else reloadOnce();
}

/** Returns 'reloading' when an update was found, 'latest' when none, 'offline' on failure. */
export async function checkForUpdates(): Promise<'reloading' | 'latest' | 'offline'> {
  if (!reg) return navigator.onLine ? 'latest' : 'offline';
  try {
    await reg.update();
  } catch {
    return 'offline';
  }
  // wait for an installing worker to finish
  const w = reg.installing;
  if (w) {
    await new Promise<void>((res) => {
      const done = () => {
        if (w.state === 'installed' || w.state === 'redundant' || w.state === 'activated') res();
      };
      w.addEventListener('statechange', done);
      setTimeout(res, 15000);
    });
  }
  if (reg.waiting || ready) {
    applyUpdate();
    return 'reloading';
  }
  return 'latest';
}

declare const __BUILD__: string;
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
