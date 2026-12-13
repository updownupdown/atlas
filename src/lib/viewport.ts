/**
 * Keep the app the size of what's actually visible, so the on-screen keyboard
 * never hides the answer field. Sets --app-h on the page, and the class "kb"
 * while a keyboard is up so screens can tighten their layout.
 */
export function trackViewport() {
  const vv = window.visualViewport;
  const root = document.documentElement;
  let tallest = 0;
  const update = () => {
    const h = vv ? vv.height : window.innerHeight;
    if (h > tallest) tallest = h;
    root.style.setProperty('--app-h', `${Math.round(h)}px`);
    root.classList.toggle('kb', h < tallest * 0.78);
    // iOS scrolls the whole page to show a focused field; the app sizes itself instead
    if (window.scrollY !== 0) window.scrollTo(0, 0);
  };
  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', () => {
    tallest = 0;
    setTimeout(update, 250);
  });
  update();
}

/** Phones and tablets: no keyboard should pop up until the player asks for one. */
export const touchFirst = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
