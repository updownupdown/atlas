import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { initProgress } from './store/progress';
import './pwa';
import { trackViewport } from './lib/viewport';

trackViewport();

const rootEl = document.getElementById('root')!;
// If something breaks before the app draws, say so instead of showing a blank page.
const showError = (msg: string) => {
  if (rootEl.childElementCount) return;
  rootEl.innerHTML = '<div class="empty" style="padding:48px 24px;text-align:center"><b>Atlas could not start.</b><br/>Try closing and opening it again.<br/><small style="opacity:.6"></small></div>';
  rootEl.querySelector('small')!.textContent = msg;
};
window.addEventListener('error', (e) => showError(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => showError(String((e.reason as Error)?.message ?? e.reason)));

let started = false;
const start = () => {
  if (started) return;
  started = true;
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
};
initProgress().finally(start);
// progress storage can be slow to open; don't wait on it forever
setTimeout(start, 2500);
