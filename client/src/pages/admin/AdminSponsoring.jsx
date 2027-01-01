import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import api from '../../api'
import { eur, day, errText, Status, useConfig } from '../sponsoring/shared'

export default function AdminSponsoring() {
  const cfg = useConfig()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => api.get('/sponsoring/admin').then(r => setData(r.data)).catch(e => setError(errText(e))), [])
  useEffect(() => { load() }, [load])
  const run = async (fn, question) => {
    if (question && !window.confirm(question)) return
    setError('')
    try { await fn(); await load() } catch (e) { setError(errText(e)) }
  }
  if (!data || !cfg) return <div style={{ padding: '2rem', color: '#888' }}>{error || 'Laden…'}</div>

  const pick = s => data.deals.filter(d => d.status === s)
  const Row = ({ d, children }) => (
    <div className="sp-row" style={{ flexWrap: 'wrap' }}>
      <span><Link to={`/sponsoring/deal/${d.id}`} style={{ fontWeight: 700, textDecoration: 'underline' }}>#{d.id} {d.company} → {d.fighter_name}</Link><br/>
        <span className="sp-muted">{cfg.placements[d.placement]}, {d.event_name}, {day(d.event_date)}</span>
        {children?.extra}</span>
      <span className="sp-actions"><span className="sp-price">{eur(d.amount_cents)}</span>{children?.actions || <Status s={d.status}/>}</span>
    </div>
  )
  const payouts = pick('approved'), disputes = pick('disputed'), refunds = pick('refund_due').filter(d => d.refund_error)

  return (
    <div className="sp" style={{ margin: 0 }}>
      <h1>Sponsoring</h1>
      <p className="sp-muted">{data.fighters.length} vechters, {data.sponsors} sponsors, {data.deals.length} deals</p>
      {!data.pay_ready && <p className="sp-error">Sponsors kunnen nog niet betalen. {!data.mollie && 'De Mollie-sleutel ontbreekt. '}{!data.company_ready && 'Vul COMPANY_NAME, COMPANY_ADDRESS, COMPANY_KVK en COMPANY_VAT in bij Railway.'}</p>}
      {error && <p className="sp-error" role="alert">{error}</p>}

      <section className="sp-section"><h2>Uitbetalen</h2>
        {!payouts.length && <p className="sp-muted">Niets uit te betalen.</p>}
        {payouts.map(d => <Row key={d.id} d={d}>{{
          extra: <><br/><span>{d.iban} op naam van {d.iban_name}, kenmerk SP-{d.id}</span></>,
          actions: <button className="btn btn-sm btn-black" onClick={() => run(() => api.post(`/sponsoring/admin/deals/${d.id}/paid`), `Heb je ${eur(d.amount_cents)} overgemaakt naar ${d.iban_name}?`)}>Is overgemaakt</button>,
        }}</Row>)}
      </section>

      <section className="sp-section"><h2>Geschillen</h2>
        {!disputes.length && <p className="sp-muted">Geen geschillen.</p>}
        {disputes.map(d => <Row key={d.id} d={d}>{{
          extra: <><br/><span>Reden: {d.dispute_reason}</span></>,
          actions: <><button className="btn btn-sm btn-black" onClick={() => run(() => api.post(`/sponsoring/admin/deals/${d.id}/decide`, { outcome: 'approve' }), 'Vechter krijgt gelijk en wordt uitbetaald?')}>Vechter betalen</button>
            <button className="btn btn-sm btn-outline" onClick={() => run(() => api.post(`/sponsoring/admin/deals/${d.id}/decide`, { outcome: 'refund' }), `Sponsor krijgt ${eur(d.total_cents)} terug?`)}>Sponsor terugbetalen</button></>,
        }}</Row>)}
      </section>

      {refunds.length > 0 && <section className="sp-section"><h2>Terugstorten mislukt</h2>{refunds.map(d => <Row key={d.id} d={d}>{{ extra: <><br/><span className="sp-error">{d.refund_error}</span></> }}</Row>)}</section>}

      <section className="sp-section"><h2>Alle deals</h2>{!data.deals.length && <p className="sp-muted">Nog geen deals.</p>}{data.deals.map(d => <Row key={d.id} d={d}/>)}</section>

      <section className="sp-section"><h2>Vechters</h2>
        {!data.fighters.length && <p className="sp-muted">Nog geen vechters.</p>}
        {data.fighters.map(f => <div className="sp-row" key={f.id}><span><strong>{f.name}</strong>{f.gym ? `, ${f.gym}` : ''}<br/><span className="sp-muted">{f.email}</span></span>
          <button className="btn btn-sm btn-outline" onClick={() => run(() => api.put(`/sponsoring/admin/fighters/${f.id}`, { active: !f.active }))}>{f.active ? 'Verbergen' : 'Weer tonen'}</button></div>)}
      </section>
    </div>
  )
}
