import { useState } from 'react'
import api from '../../api'
import { errText, ErrorLine, Field } from './shared'

const EMPTY = { company: '', kvk: '', vat: '', address: '', postal_code: '', city: '', website: '', alerts: false }

export default function CompanyForm({ value, onSaved }) {
  const [f, setF] = useState(() => value ? Object.fromEntries(Object.keys(EMPTY).map(k => [k, k === 'alerts' ? !!value[k] : value[k] || ''])) : EMPTY)
  const [state, setState] = useState({})
  const set = k => e => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setState({}) }
  const submit = async e => {
    e.preventDefault(); setState({ busy: true })
    try { const r = await api.put('/sponsoring/company', f); setState({ ok: true }); onSaved(r.data) }
    catch (err) { setState({ error: errText(err) }) }
  }
  return (
    <form className="sp-form" onSubmit={submit}>
      <Field label="Bedrijfsnaam"><input className="input" required maxLength={120} autoComplete="organization" value={f.company} onChange={set('company')}/></Field>
      <div className="sp-form-row">
        <Field label="KvK-nummer"><input className="input" required inputMode="numeric" maxLength={8} value={f.kvk} onChange={set('kvk')}/></Field>
        <Field label="Btw-nummer (mag leeg)"><input className="input" maxLength={20} value={f.vat} onChange={set('vat')}/></Field>
      </div>
      <Field label="Straat en huisnummer"><input className="input" required autoComplete="street-address" value={f.address} onChange={set('address')}/></Field>
      <div className="sp-form-row">
        <Field label="Postcode"><input className="input" required autoComplete="postal-code" maxLength={12} value={f.postal_code} onChange={set('postal_code')}/></Field>
        <Field label="Plaats"><input className="input" required autoComplete="address-level2" value={f.city} onChange={set('city')}/></Field>
      </div>
      <Field label="Website (mag leeg)"><input className="input" type="url" placeholder="https://" value={f.website} onChange={set('website')}/></Field>
      <label className="sp-check"><input type="checkbox" checked={f.alerts} onChange={set('alerts')}/><span>Mail mij als er nieuwe gevechten zijn om te sponsoren. Afmelden kan altijd.</span></label>
      <ErrorLine>{state.error}</ErrorLine>
      {state.ok && <p className="sp-ok" role="status">Opgeslagen.</p>}
      <div><button className="btn btn-black" disabled={state.busy}>{state.busy ? 'Opslaan…' : 'Opslaan'}</button></div>
    </form>
  )
}
