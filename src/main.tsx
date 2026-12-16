import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import './styles/brand-v4-tokens.css';
import './styles/command-center.css';
import './styles/enterprise-hero.css';
import { validateGeminiConfig } from './lib/gemini.ts';
import { captureAffiliateRef } from './lib/affiliate.ts';
import { ensureCsrfCookie } from './lib/csrf.ts';

// Fetch monitoring alongside the application instead of making its SDKs a
// blocking dependency of the first render. Buffered performance observers retain
// navigation entries; Sentry is configured before the collectors start reporting.
void Promise.all([import('./lib/sentry.ts'), import('./lib/performance/index.ts')])
  .then(([{ initSentry }, { initPerformanceMonitoring }]) => {
    initSentry();
    initPerformanceMonitoring();
  })
  .catch((error: unknown) => console.warn('Monitoring konnte nicht initialisiert werden.', error));

// Capture ?ref=<code> for affiliate tracking (90-day localStorage TTL).
captureAffiliateRef();

// CSRF-Cookie für same-origin mutierende Requests. 404 im Vite-Dev ist ok.
void ensureCsrfCookie();

// Soft probe — logs a warning if Gemini is unset but never blocks render.
// Hard validation moves to call sites that actually use the Gemini SDK.
validateGeminiConfig();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
