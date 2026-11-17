import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// The evaluation page and its test images are only downloaded when asked for.
// oxlint-disable-next-line react/only-export-components -- this entry file exports nothing by design
const Eval = lazy(() => import('./eval/Eval.tsx').then((m) => ({ default: m.Eval })))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(location.search).has('eval') ? <Suspense fallback={null}><Eval /></Suspense> : <App />}
  </StrictMode>,
)

// Offline shell. Production only: in development it would cache stale modules.
// Not inside the Android app: there the files are already on the phone.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !('NumberLensAndroid' in window)) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((reg) => {
      const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin))
      reg.active?.postMessage({ type: 'cache', urls })
    }).catch(() => { /* the app works without it */ })
  })
}
