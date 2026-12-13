import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { initProgress } from './store/progress';
import './pwa';
import { trackViewport } from './lib/viewport';

trackViewport();

initProgress().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
