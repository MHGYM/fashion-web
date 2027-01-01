import { useState, useEffect } from 'react'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import api from '../../api'
import { useAuth } from '../../context/AuthContext'
import usePageTitle from '../../hooks/usePageTitle'
import { eur, day, errText, useConfig, Loading, ErrorLine, Field, ImageUpload } from './shared'
import CompanyForm from './CompanyForm'

function Booking({ fight, offer, fighter, cfg, onClose }) {
  const { user } = useAuth()
  const loc = useLocation()
  const navigate = useNavigate()
  const [company, setCompany] = useState()
  const [logo, setLogo] = useState('')
  const [message, setMessage] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (user) api.get('/sponsoring/mine').then(r => setCompany(r.data.company)).catch(e => setError(errText(e))) }, [user])

  const next = encodeURIComponent(loc.pathname)
  const submit = async e => {
    e.preventDefault(); setError(''); setBusy(true)
    try {
      const r = await api.post('/sponsoring/deals', { fight_id: fight.id, placement: offer.placement, amount_cents: offer.amount_cents, logo_url: logo, message, agree })
      navigate(`/sponsoring/deal/${r.data.id}`)
    } catch (err) { setError(errText(err)); setBusy(false) }
  }

  return (
    <div className="sp-tax" style={{ margin: '1rem 0' }}>
      <h3>{cfg.placements[offer.placement]}</h3>
      <div className="sp-row"><span>Voor {fighter.name}</span><span className="sp-price">{eur(offer.amount_cents)}</span></div>
      <div className="sp-row"><span>Servicekosten ({cfg.fee_pct}%)</span><span className="sp-price">{eur(offer.fee_cents)}</span></div>
      <div className="sp-row"><span>Btw</span><span className="sp-price">{eur(offer.vat_cents)}</span></div>
      <div className="sp-row" style={{ marginBottom: '1.25rem' }}><strong>Totaal</strong><span className="sp-price">{eur(offer.total_cents)}</span></div>

      {!user ? (
        <div className="sp-actions">
          <Link className="btn btn-black" to={`/register?next=${next}`}>Maak een account</Link>
          <Link className="btn btn-outline" to={`/login?next=${next}`}>Inloggen</Link>
        </div>
      ) : company === undefined ? (error ? <ErrorLine>{error}</ErrorLine> : <Loading/>)
        : company === null ? <><p style={{ marginBottom: '1rem' }}>Vul eerst je bedrijfsgegevens in voor het contract en de factuur.</p><CompanyForm value={null} onSaved={setCompany}/></>
        : (
          <form className="sp-form" onSubmit={submit}>
            <ImageUpload label="Logo van je bedrijf" hint="Het liefst een grote PNG met doorzichtige achtergrond." value={logo} onChange={setLogo}/>
            <Field label="Bericht aan de vechter (mag leeg)"><textarea className="input" rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)}/></Field>
            <label className="sp-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)}/>
              <span>Ik ga akkoord met de <Link to="/sponsoring/voorwaarden" target="_blank" style={{ textDecoration: 'underline' }}>voorwaarden</Link> en betaal {eur(offer.total_cents)} als de vechter ja zegt. Mijn logo is geen reclame voor gokken, tabak, vapes of drugs.</span></label>
            <ErrorLine>{error}</ErrorLine>
            <div className="sp-actions">
              <button className="btn btn-black" disabled={busy || !logo || !agree}>{busy ? 'Versturen…' : 'Voorstel versturen'}</button>
              <button type="button" className="btn btn-outline" onClick={onClose}>Sluiten</button>
            </div>
            <small className="sp-muted">Je betaalt nu nog niets.</small>
          </form>
        )}
    </div>
  )
}

export default function FighterPage() {
  const { slug } = useParams()
  const cfg = useConfig()
  const [f, setF] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  usePageTitle(f ? `Sponsor ${f.name}` : 'Vechter')
  useEffect(() => { setF(null); setError(''); api.get(`/sponsoring/fighters/${slug}`).then(r => setF(r.data)).catch(e => setError(errText(e))) }, [slug])

  if (error) return <div className="sp-empty">{error}<br/><br/><Link to="/sponsoring" className="btn btn-black">Alle vechters</Link></div>
  if (!f || !cfg) return <Loading/>
  const facts = [['Vechtsport', f.discipline], ['Niveau', f.level], ['Gewichtsklasse', f.weight_class], ['Record', f.record], ['Gym', f.gym], ['Woonplaats', f.city]].filter(x => x[1])

  return (
    <div className="sp">
      <div className="sp-profile">
        <div>
          <div className="sp-photo" role={f.photo_url ? 'img' : undefined} aria-label={f.photo_url ? f.name : undefined} style={f.photo_url ? { backgroundImage: `url(${f.photo_url})` } : undefined}>{!f.photo_url && f.name[0]}</div>
          <dl className="sp-facts">
            {facts.map(([k, v]) => <FactRow key={k} k={k} v={v}/>)}
            {f.instagram && <FactRow k="Instagram" v={<a href={`https://instagram.com/${f.instagram}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>@{f.instagram}</a>}/>}
            {f.followers > 0 && <FactRow k="Volgers" v={Number(f.followers).toLocaleString('nl-NL')}/>}
          </dl>
        </div>
        <div>
          <h1>{f.name}</h1>
          {f.bio && <p className="sp-bio" style={{ marginTop: '1rem' }}>{f.bio}</p>}
          <section className="sp-section">
            <h2>Sponsor een gevecht</h2>
            {!f.fights.length && <p className="sp-muted">{f.name} heeft nu geen gevecht open staan.</p>}
            {f.fights.map(fight => (
              <div className="sp-fight" key={fight.id}>
                <h3>{fight.event_name}</h3>
                <p className="sp-muted">{[day(fight.event_date), fight.city, fight.audience > 0 && `${Number(fight.audience).toLocaleString('nl-NL')} bezoekers verwacht`].filter(Boolean).join(', ')}</p>
                {fight.broadcast && <p className="sp-muted">Te zien via {fight.broadcast}</p>}
                {fight.offers.map(o => {
                  const key = `${fight.id}-${o.placement}`
                  return (
                    <div key={key}>
                      <div className="sp-row">
                        <span>{cfg.placements[o.placement]}</span>
                        <span className="sp-actions" style={{ flexWrap: 'nowrap' }}>
                          <span className="sp-price">{eur(o.amount_cents)}</span>
                          <button className="btn btn-sm btn-black" disabled={o.taken} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{o.taken ? 'Bezet' : 'Kies'}</button>
                        </span>
                      </div>
                      {open === key && <Booking fight={fight} offer={o} fighter={f} cfg={cfg} onClose={() => setOpen(null)}/>}
                    </div>
                  )
                })}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  )
}
const FactRow = ({ k, v }) => <><dt>{k}</dt><dd>{v}</dd></>
