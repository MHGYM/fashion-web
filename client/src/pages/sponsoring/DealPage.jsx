import { useState, useEffect, useCallback } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import api from '../../api'
import usePageTitle from '../../hooks/usePageTitle'
import { eur, day, errText, today, useConfig, Loading, ErrorLine, Field, ImageUpload, RequireLogin, Status, downloadPdf } from './shared'

const Next = ({ title, text, children }) => <section className="sp-next"><h2>{title}</h2>{text && <p>{text}</p>}{children}</section>

function ProofForm({ act, busy }) {
  const [files, setFiles] = useState([])
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  return (
    <form className="sp-form" onSubmit={e => { e.preventDefault(); act('proof', { files, url, note }) }}>
      {files.length > 0 && <div className="sp-proof">{files.map(f => <img key={f} src={f} alt="Jouw bewijsfoto"/>)}</div>}
      {files.length < 6 && <ImageUpload key={files.length} label="Foto waarop het logo te zien is" hint="Maximaal 6 foto's." value="" onChange={u => setFiles(l => [...l, u])}/>}
      <Field label="Link naar de video (mag leeg)"><input className="input" type="url" placeholder="https://" value={url} onChange={e => setUrl(e.target.value)}/></Field>
      <Field label="Toelichting (mag leeg)" hint="Bijvoorbeeld op welke minuut je opkomt."><textarea className="input" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)}/></Field>
      <div><button className="btn sp-gold" disabled={busy || !files.length}>Bewijs versturen</button></div>
    </form>
  )
}

function ReasonForm({ label, button, onSubmit, busy, onClose }) {
  const [reason, setReason] = useState('')
  return (
    <form className="sp-form" onSubmit={e => { e.preventDefault(); onSubmit(reason) }}>
      <Field label={label}><textarea className="input" rows={3} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)}/></Field>
      <div className="sp-actions"><button className="btn sp-gold" disabled={busy || !reason.trim()}>{button}</button><button type="button" className="btn btn-outline" onClick={onClose}>Terug</button></div>
    </form>
  )
}

function Deal() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const cfg = useConfig()
  usePageTitle('Sponsordeal')
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState('')
  const [agree, setAgree] = useState(false)
  const [allowed, setAllowed] = useState(false)
  const [tries, setTries] = useState(0)

  const load = useCallback(() => api.get(`/sponsoring/deals/${id}`).then(r => setD(r.data)).catch(e => setError(errText(e))), [id])
  useEffect(() => { load() }, [load])
  // Terug van Mollie: kort wachten tot de betaling bevestigd is
  const waiting = params.get('betaald') === '1' && d?.status === 'accepted' && tries < 10
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => { setTries(n => n + 1); load() }, 2000)
    return () => clearTimeout(t)
  }, [waiting, tries, load])

  const act = async (action, body = {}) => {
    setBusy(true); setError('')
    try { const r = await api.post(`/sponsoring/deals/${id}/${action}`, body); setD(r.data); setForm('') }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  const pay = async () => {
    setBusy(true); setError('')
    try {
      const r = (await api.post(`/sponsoring/deals/${id}/pay`)).data
      if (r.url) { window.location.href = r.url; return }
      if (r.mock) { setBusy(false); return act('mock-pay') }
      await load()
    } catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  const pdf = (kind, name, q = '') => downloadPdf(`/sponsoring/deals/${id}/${kind}.pdf${q}`, name).catch(() => setError('Downloaden lukt nu niet.'))

  if (!d) return error ? <div className="sp-empty">{error}</div> : <Loading/>
  if (!cfg) return <Loading/>
  const fighter = d.role === 'fighter', sponsor = d.role === 'sponsor'
  const s = d.status
  const cancelBtn = <button className="btn btn-outline" disabled={busy} onClick={() => window.confirm('Deze deal annuleren?') && act('cancel')}>Annuleren</button>

  let next = null
  if (s === 'proposed') next = fighter ? (
    <Next title={`${d.company} wil jou sponsoren`} text={`Je krijgt ${eur(d.amount_cents)} na je bewijs.`}>
      <div className="sp-form">
        <label className="sp-check"><input type="checkbox" checked={allowed} onChange={e => setAllowed(e.target.checked)}/><span>De organisatie van het gevecht staat deze sponsoruiting toe.</span></label>
        <label className="sp-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)}/><span>Ik ga akkoord met de <Link to="/sponsoring/voorwaarden" target="_blank">voorwaarden</Link> en het contract hieronder.</span></label>
        <div className="sp-actions"><button className="btn sp-gold" disabled={busy || !agree || !allowed} onClick={() => act('accept', { agree, allowed })}>Deal accepteren</button><button className="btn btn-outline" disabled={busy} onClick={() => window.confirm('Dit voorstel afwijzen?') && act('decline')}>Afwijzen</button></div>
      </div>
    </Next>
  ) : sponsor && <Next title="Je voorstel is verstuurd" text={`${d.fighter_name} heeft ${cfg.days.answer} dagen om te reageren. Je krijgt een mail.`}>{cancelBtn}</Next>
  if (s === 'accepted') next = waiting ? <Next title="Betaling controleren…" text="Een moment geduld."/> : sponsor ? (
    <Next title={`${d.fighter_name} zegt ja`} text={`Betaal ${eur(d.total_cents)} om de deal vast te leggen. Komt er geen bewijs, dan krijg je alles terug.`}>
      <div className="sp-actions"><button className="btn sp-gold" disabled={busy} onClick={pay}>{cfg.mock ? 'Betaling simuleren' : 'Nu betalen'}</button>{cancelBtn}</div>
    </Next>
  ) : fighter && <Next title="Wacht op de betaling" text="Laat het logo nog niet drukken. Je krijgt een mail zodra de sponsor heeft betaald.">{cancelBtn}</Next>
  if (s === 'paid') next = fighter ? (
    form === 'cancel' ? <Next title="Gevecht gaat niet door" text="De sponsor krijgt al zijn geld terug."><ReasonForm label="Wat is er gebeurd?" button="Deal annuleren" busy={busy} onSubmit={reason => act('cancel', { reason })} onClose={() => setForm('')}/></Next>
      : d.event_date <= today() ? <Next title="Upload je bewijs" text={`Zodra het is goedgekeurd krijg je ${eur(d.amount_cents)}. Je hebt ${cfg.days.proof} dagen na je gevecht.`}><ProofForm act={act} busy={busy}/><br/><button className="btn btn-outline" onClick={() => setForm('cancel')}>Ik heb niet gevochten</button></Next>
      : <Next title="De sponsor heeft betaald" text={`Download het logo en zorg dat het op ${day(d.event_date)} goed zichtbaar is. Laat tijdens het gevecht foto's maken.`}><div className="sp-actions"><a className="btn sp-gold" href={d.logo_url} download>Logo downloaden</a><button className="btn btn-outline" onClick={() => setForm('cancel')}>Gevecht gaat niet door</button></div></Next>
  ) : sponsor && <Next title="Alles staat vast" text={`Na ${day(d.event_date)} uploadt ${d.fighter_name} het bewijs. Jij controleert het hier.`}/>
  if (s === 'proof') next = sponsor ? (
    form === 'dispute' ? <Next title="Bewijs afkeuren"><ReasonForm label="Wat klopt er niet?" button="Afkeuren" busy={busy} onSubmit={reason => act('dispute', { reason })} onClose={() => setForm('')}/></Next>
      : <Next title="Klopt het bewijs?" text={`Bekijk de beelden hieronder. Reageer je niet binnen ${cfg.days.review} dagen, dan keuren we het automatisch goed.`}><div className="sp-actions"><button className="btn sp-gold" disabled={busy} onClick={() => act('approve')}>Goedkeuren</button><button className="btn btn-outline" onClick={() => setForm('dispute')}>Er klopt iets niet</button></div></Next>
  ) : fighter && <Next title="Bewijs verstuurd" text={`De sponsor heeft ${cfg.days.review} dagen om te controleren. Daarna wordt het automatisch goedgekeurd.`}/>
  if (s === 'disputed') next = fighter ? <Next title="De sponsor keurt het bewijs af" text={d.dispute_reason}><ProofForm act={act} busy={busy}/></Next>
    : sponsor && <Next title="Je hebt het bewijs afgekeurd" text="De vechter kan nieuw bewijs sturen. Komen jullie er niet uit, dan beslist FightMarketing."><button className="btn sp-gold" disabled={busy} onClick={() => act('approve')}>Toch goedkeuren</button></Next>
  if (s === 'approved') next = fighter ? <Next title="Goedgekeurd" text={`${eur(d.amount_cents)} staat klaar en wordt naar je rekening overgemaakt.`}/> : sponsor && <Next title="Bedankt voor je steun" text="Je hebt het bewijs goedgekeurd. Je mag de beelden delen op je eigen kanalen."/>
  if (s === 'paid_out') next = <Next title="Deal afgerond" text={fighter ? `${eur(d.amount_cents)} is naar je overgemaakt.` : 'De vechter is uitbetaald.'}/>
  if (s === 'refund_due') next = <Next title="Geld gaat terug" text="We storten het hele bedrag terug naar de sponsor."/>
  if (s === 'refunded') next = <Next title="Geld is teruggestort" text={d.refund_reason}/>

  return (
    <div className="sp sp-narrow">
      <Link to={`/sponsoring/mijn?tab=${fighter ? 'vechter' : 'sponsor'}`} className="sp-muted">← Mijn sponsoring</Link>
      <h1 style={{ margin: '0.75rem 0 0.6rem' }}>{cfg.placements[d.placement]}</h1>
      <Status s={s}/>
      <ErrorLine>{error}</ErrorLine>
      {next}

      {d.proof_files.length > 0 && (
        <section style={{ marginBottom: '2rem' }}>
          <h2>Bewijs</h2>
          <div className="sp-proof">{d.proof_files.map((f, i) => <a key={f} href={f} target="_blank" rel="noopener noreferrer"><img src={f} alt={`Bewijsfoto ${i + 1}`}/></a>)}</div>
          {d.proof_url && <p><a href={d.proof_url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline', overflowWrap: 'anywhere' }}>{d.proof_url}</a></p>}
          {d.proof_note && <p className="sp-bio">{d.proof_note}</p>}
        </section>
      )}

      <section>
        <h2>Afspraak</h2>
        <dl className="sp-facts">
          <dt>Vechter</dt><dd>{d.fighter_name}</dd>
          <dt>Sponsor</dt><dd>{d.company}</dd>
          <dt>Evenement</dt><dd>{d.event_name}{d.event_city ? `, ${d.event_city}` : ''}</dd>
          <dt>Datum</dt><dd>{day(d.event_date)}</dd>
          <dt>Voor de vechter</dt><dd>{eur(d.amount_cents)}</dd>
          <dt>Totaal sponsor</dt><dd>{eur(d.total_cents)} inclusief btw</dd>
        </dl>
        {d.message && <p className="sp-bio" style={{ marginBottom: '1rem' }}>“{d.message}”</p>}
        <img className="sp-logo" src={d.logo_url} alt={`Logo van ${d.company}`}/>
      </section>
      <section className="sp-section">
        <h2>Documenten</h2>
        <div className="sp-actions">
          <button className="btn btn-outline" onClick={() => pdf('contract', `contract-deal-${id}.pdf`)}>Contract</button>
          {d.has_invoice && <button className="btn btn-outline" onClick={() => pdf('invoice', `factuur-deal-${id}.pdf`)}>Factuur</button>}
          {d.has_invoice && d.refunded_at && <button className="btn btn-outline" onClick={() => pdf('invoice', `creditfactuur-deal-${id}.pdf`, '?credit=1')}>Creditfactuur</button>}
        </div>
      </section>
    </div>
  )
}
export default function DealPage() { return <RequireLogin><Deal/></RequireLogin> }
