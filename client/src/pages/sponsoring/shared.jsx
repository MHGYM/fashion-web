import { useState, useEffect } from 'react'
import { useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import api from '../../api'
import './sponsoring.css'

export const eur = c => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: c % 100 ? 2 : 0 }).format(Number(c) / 100)
export const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })
export const errText = e => e.response?.data?.error || 'Er ging iets mis. Probeer het opnieuw.'
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date())

export const STATUS = {
  proposed:   'Wacht op vechter',
  declined:   'Afgewezen',
  expired:    'Verlopen',
  cancelled:  'Geannuleerd',
  accepted:   'Wacht op betaling',
  paid:       'Betaald, wacht op bewijs',
  proof:      'Bewijs controleren',
  disputed:   'Bewijs afgekeurd',
  approved:   'Uitbetaling klaar',
  paid_out:   'Uitbetaald',
  refund_due: 'Terugstorten',
  refunded:   'Teruggestort',
}
export const Status = ({ s }) => <span className={`sp-status sp-status-${s}`}>{STATUS[s] || s}</span>

let cached
export function useConfig() {
  const [cfg, setCfg] = useState(cached)
  useEffect(() => { if (!cached) api.get('/sponsoring/config').then(r => { cached = r.data; setCfg(r.data) }).catch(() => {}) }, [])
  return cfg
}

/** Stuurt naar inloggen en daarna terug naar dezelfde pagina. */
export function RequireLogin({ children, register }) {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <Loading/>
  if (!user) return <Navigate replace to={`/${register ? 'register' : 'login'}?next=${encodeURIComponent(loc.pathname + loc.search)}`}/>
  return children
}

export const Loading = () => <div className="sp-empty" role="status">Laden…</div>
export const ErrorLine = ({ children }) => children ? <p className="sp-error" role="alert">{children}</p> : null

export function Field({ label, hint, children }) {
  return <label className="sp-field"><span className="label">{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function ImageUpload({ label, hint, value, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async e => {
    const file = e.target.files[0]; e.target.value = ''
    if (!file) return
    setBusy(true); setError('')
    try {
      const fd = new FormData(); fd.append('image', file)
      onChange((await api.post('/sponsoring/upload', fd)).data.url)
    } catch (err) { setError(errText(err)) }
    setBusy(false)
  }
  return (
    <div className="sp-field">
      <span className="label">{label}</span>
      <label className="sp-upload">
        {value && <img src={value} alt=""/>}
        <span>{busy ? 'Uploaden…' : value ? 'Andere kiezen' : 'Kies een foto'}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} disabled={busy}/>
      </label>
      {hint && <small>{hint}</small>}
      <ErrorLine>{error}</ErrorLine>
    </div>
  )
}

export async function downloadPdf(path, filename) {
  const r = await api.get(path, { responseType: 'blob' })
  const url = URL.createObjectURL(r.data)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
