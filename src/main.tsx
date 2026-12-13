import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/700.css';
import './styles.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// offline support for site visits (production only)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      const urls = [location.pathname, ...performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin))];
      (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ type: 'cache', urls });
      // the project viewer loads on demand; fetch it now so it's cached too
      setTimeout(() => import('./components/ProjectView'), 3000);
    } catch {
      /* not available (e.g. private mode) */
    }
  });
}
