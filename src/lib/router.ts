import { useSyncExternalStore } from 'react';

export interface Route {
  path: string[];
  q: URLSearchParams;
}

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, qs] = h.split('?');
  return { path: p ? p.split('/').filter(Boolean) : [], q: new URLSearchParams(qs ?? '') };
}

let cur = parse();
let key = location.hash;
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => {
  cur = parse();
  key = location.hash;
  subs.forEach((s) => s());
});

export function useRoute() {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => key,
  );
  return cur;
}

export function go(path: string, replace = false) {
  const h = '#/' + path.replace(/^\//, '');
  if (replace) history.replaceState(null, '', h);
  else history.pushState(null, '', h);
  cur = parse();
  key = location.hash;
  subs.forEach((s) => s());
}

/** Leave a game or sub-screen: go back if we came from inside the app. */
export function back(fallback = '') {
  if (history.state?.inApp !== false && history.length > 1 && document.referrer !== location.href) {
    const before = location.hash;
    history.back();
    // if nothing changed (opened directly), use the fallback
    setTimeout(() => {
      if (location.hash === before) go(fallback, true);
    }, 80);
  } else go(fallback, true);
}
