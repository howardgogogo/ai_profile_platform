import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'

// TEMP: capture runtime errors across reloads to diagnose "page refresh on history render"
const ERR_KEY = '__hermes_err_log__'
const logErr = (e: any) => {
  try {
    const entry = { t: Date.now(), msg: String(e?.message || e), stack: String(e?.stack || '') }
    const prev = JSON.parse(localStorage.getItem(ERR_KEY) || '[]')
    prev.push(entry)
    localStorage.setItem(ERR_KEY, JSON.stringify(prev.slice(-20)))
  } catch {}
}
window.addEventListener('error', (e) => logErr(e.error || e.message))
window.addEventListener('unhandledrejection', (e) => logErr(e.reason))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
