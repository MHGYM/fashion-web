import { useState, useEffect } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import api from '../../api'
import usePageTitle from '../../hooks/usePageTitle'
import { eur, day, errText, today, useConfig, Loading, ErrorLine, Field, ImageUpload, RequireLogin, Status } from './shared'
import CompanyForm from './CompanyForm'

const FIELDS = ['name', 'birth_date', 'discipline', 'level', 'weight_class', 'record', 'gym', 'city', 'bio', 'photo_url', 'instagram', 'followers', 'iban', 'iban_name']
const SPORTS = ['Kickboksen', 'Boksen', 'MMA', 'Muay Thai', 'Grappling', 'Judo', 'Karate', 'Anders']
const LEVELS = ['Nieuweling', 'Amateur', 'Semi-prof', 'Prof']

function FighterForm({ value, onSaved }) {
  const [f, setF] = useState(() => Object.fromEntries(FIELDS.map(k => [k, value?.[k] || (k === 'discipline' ? SPORTS[0] : k === 'level' ? LEVELS[0] : '')])))
  const [state, setState] = useState({})
  const set = k => e => { setF({ ...f, [k]: e.target.value }); setState({}) }
  const submit = async e => {
    e.preventDefault(); setState({ busy: true })
    try { const r = await api.put('/sponsoring/fighter', f); setState({ ok: true }); onSaved(r.data) }
    catch (err) { setState({ error: errText(err) }) }
  }
  return (
    <form className="sp-form" onSubmit={submit}>
      <ImageUpload label="Je foto" hint="Een actiefoto of portret waar je goed op staat." value={f.photo_url} onChange={v => { setF({ ...f, photo_url: v }); setState({}) }}/>
      <div className="sp-form-row">
        <Field label="Naam of vechtersnaam"><input className="input" required maxLength={80} value={f.name} onChange={set('name')}/></Field>
        <Field label="Geboortedatum" hint="Je moet 18 of ouder zijn. Niemand anders ziet dit."><input className="input" type="date" required value={f.birth_date} onChange={set('birth_date')}/></Field>
      </div>
      <div className="sp-form-row">
        <Field label="Vechtsport"><select className="input" value={f.discipline} onChange={set('discipline')}>{SPORTS.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Niveau"><select className="input" value={f.level} onChange={set('level')}>{LEVELS.map(s => <option key={s}>{s}</option>)}</select></Field>
      </div>
      <div className="sp-form-row">
        <Field label="Gewichtsklasse"><input className="input" placeholder="Bijvoorbeeld -75 kg" value={f.weight_class} onChange={set('weight_class')}/></Field>
        <Field label="Record"><input className="input" placeholder="Bijvoorbeeld 12-3-1" value={f.record} onChange={set('record')}/></Field>
      </div>
      <div className="sp-form-row">
        <Field label="Gym"><input className="input" value={f.gym} onChange={set('gym')}/></Field>
        <Field label="Woonplaats"><input className="input" value={f.city} onChange={set('city')}/></Field>
      </div>
      <div className="sp-form-row">
        <Field label="Instagram"><input className="input" placeholder="jouwnaam" autoCapitalize="none" value={f.instagram} onChange={set('instagram')}/></Field>
        <Field label="Aantal volgers"><input className="input" type="number" min={0} inputMode="numeric" value={f.followers} onChange={set('followers')}/></Field>
      </div>
      <Field label="Jouw verhaal" hint="Waarom moet een bedrijf juist jou sponsoren?"><textarea className="input" rows={5} maxLength={1000} value={f.bio} onChange={set('bio')}/></Field>
      <div className="sp-form-row">
        <Field label="IBAN" hint="Nodig voor je eerste deal. Niet zichtbaar voor sponsors."><input className="input" autoComplete="off" value={f.iban} onChange={set('iban')}/></Field>
        <Field label="Naam rekeninghouder"><input className="input" value={f.iban_name} onChange={set('iban_name')}/></Field>
      </div>
      <ErrorLine>{state.error}</ErrorLine>
      {state.ok && <p className="sp-ok" role="status">Opgeslagen.</p>}
      <div><button className="btn btn-black" disabled={state.busy}>{state.busy ? 'Opslaan…' : value ? 'Opslaan' : 'Maak mijn profiel'}</button></div>
    </form>
  )
}

function FightForm({ cfg, onSaved }) {
  const blank = { event_name: '', event_date: '', city: '', broadcast: '', audience: '' }
  const [f, setF] = useState(blank)
  const [prices, setPrices] = useState({})
  const [state, setState] = useState({})
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const submit = async e => {
    e.preventDefault(); setState({ busy: true })
    const offers = Object.entries(prices).map(([placement, v]) => ({ placement, amount_cents: Math.round(Number(String(v).replace(',', '.')) * 100) }))
    try { const r = await api.post('/sponsoring/fights', { ...f, offers }); setF(blank); setPrices({}); setState({}); onSaved(r.data.fights) }
    catch (err) { setState({ error: errText(err) }) }
  }
  const toggle = k => { const p = { ...prices }; k in p ? delete p[k] : p[k] = ''; setPrices(p) }
  return (
    <form className="sp-form" onSubmit={submit}>
      <div className="sp-form-row">
        <Field label="Evenement"><input className="input" required maxLength={120} value={f.event_name} onChange={set('event_name')}/></Field>
        <Field label="Datum"><input className="input" type="date" required min={today()} value={f.event_date} onChange={set('event_date')}/></Field>
      </div>
      <div className="sp-form-row">
        <Field label="Plaats"><input className="input" value={f.city} onChange={set('city')}/></Field>
        <Field label="Verwacht aantal bezoekers"><input className="input" type="number" min={0} inputMode="numeric" value={f.audience} onChange={set('audience')}/></Field>
      </div>
      <Field label="Waar wordt het gefilmd of uitgezonden?"><input className="input" placeholder="Bijvoorbeeld YouTube of livestream" value={f.broadcast} onChange={set('broadcast')}/></Field>
      <fieldset style={{ border: 0 }}>
        <legend className="label">Waar mag een logo komen, en voor hoeveel?</legend>
        {Object.entries(cfg.placements).map(([k, name]) => (
          <div className="sp-offer" key={k}>
            <input type="checkbox" id={`o-${k}`} checked={k in prices} onChange={() => toggle(k)}/>
            <label htmlFor={`o-${k}`}>{name}</label>
            {k in prices && <input className="input" aria-label={`Prijs in euro voor ${name}`} placeholder="€" required inputMode="decimal" value={prices[k]} onChange={e => setPrices({ ...prices, [k]: e.target.value })}/>}
          </div>
        ))}
        <small className="sp-muted">Minimaal {eur(cfg.min_cents)} per plek. Je krijgt dit bedrag helemaal. Het drukken betaal je zelf, dus tel dat mee. Vraag je promotor of bond eerst of een plaktattoo mag.</small>
      </fieldset>
      <ErrorLine>{state.error}</ErrorLine>
      <div><button className="btn btn-black" disabled={state.busy}>{state.busy ? 'Opslaan…' : 'Gevecht toevoegen'}</button></div>
    </form>
  )
}

const DealList = ({ deals, cfg, empty }) => !deals.length ? <p className="sp-muted">{empty}</p> : deals.map(d => (
  <Link to={`/sponsoring/deal/${d.id}`} className="sp-row" key={d.id}>
    <span><strong>{d.role === 'fighter' ? d.company : d.fighter_name}</strong><br/><span className="sp-muted">{cfg.placements[d.placement]}, {d.event_name}</span></span>
    <span style={{ textAlign: 'right' }}><span className="sp-price">{eur(d.role === 'fighter' ? d.amount_cents : d.total_cents)}</span><br/><Status s={d.status}/></span>
  </Link>
))

function Share({ slug }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/sponsoring/vechter/${slug}`
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Word mijn sponsor', text: 'Jouw logo op mijn shirt of rug tijdens mijn volgende gevecht?', url }) } catch { /* gesloten */ } return }
    try { await navigator.clipboard.writeText(url); setCopied(true) } catch { window.prompt('Kopieer je link', url) }
  }
  return (
    <div className="sp-next">
      <h2>Deel je profiel</h2>
      <p>Stuur je link naar ondernemers die je kent of zet hem in je Instagram-bio. Zo vind je het snelst een sponsor.</p>
      <div className="sp-actions"><button className="btn sp-gold" onClick={share}>{copied ? 'Link gekopieerd' : 'Deel mijn link'}</button><Link className="btn btn-outline" to={`/sponsoring/vechter/${slug}`}>Bekijk mijn profiel</Link></div>
    </div>
  )
}

function Mine() {
  usePageTitle('Mijn sponsoring')
  const cfg = useConfig()
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(false)
  useEffect(() => { api.get('/sponsoring/mine').then(r => setData(r.data)).catch(e => setError(errText(e))) }, [])
  if (error && !data) return <div className="sp-empty">{error}</div>
  if (!data || !cfg) return <Loading/>

  const tab = params.get('tab') || (data.company && !data.fighter ? 'sponsor' : 'vechter')
  const { fighter, company, fights, deals } = data
  const remove = async id => {
    if (!window.confirm('Dit gevecht weghalen?')) return
    setError('')
    try { await api.delete(`/sponsoring/fights/${id}`); setData(d => ({ ...d, fights: d.fights.filter(f => f.id !== id) })) } catch (e) { setError(errText(e)) }
  }

  return (
    <div className="sp sp-narrow">
      <h1>Mijn sponsoring</h1>
      <div className="sp-tabs" role="tablist">
        {[['vechter', 'Ik ben vechter'], ['sponsor', 'Ik ben sponsor']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k }, { replace: true })}>{l}</button>)}
      </div>

      {tab === 'vechter' ? (!fighter ? (
        <><h2>Maak je gratis vechtersprofiel</h2><FighterForm onSaved={f => setData(d => ({ ...d, fighter: f }))}/></>
      ) : (
        <>
          {!fighter.active && <p className="sp-error">Je profiel staat uit. Mail info@fightmarketing.nl als je denkt dat dit niet klopt.</p>}
          {fights.length > 0 && <Share slug={fighter.slug}/>}
          <section><h2>Mijn deals</h2><DealList cfg={cfg} deals={deals.filter(d => d.role === 'fighter')} empty="Nog geen voorstellen. Zodra een sponsor jou kiest krijg je een mail."/></section>
          <section className="sp-section">
            <h2>Mijn gevechten</h2>
            <ErrorLine>{error}</ErrorLine>
            {fights.map(f => <div className="sp-row" key={f.id}><span><strong>{f.event_name}</strong><br/><span className="sp-muted">{day(f.event_date)}, {f.offers.length} {f.offers.length === 1 ? 'plek' : 'plekken'}</span></span><button className="btn btn-sm btn-outline" onClick={() => remove(f.id)}>Weghalen</button></div>)}
            <h3 style={{ margin: '1.75rem 0 1rem' }}>Gevecht toevoegen</h3>
            <FightForm cfg={cfg} onSaved={f => setData(d => ({ ...d, fights: f }))}/>
          </section>
          <section className="sp-section">
            <h2>Mijn profiel</h2>
            {edit ? <FighterForm value={fighter} onSaved={f => setData(d => ({ ...d, fighter: f }))}/> : (
              <>{!fighter.iban && <p style={{ marginBottom: '1rem' }}>Vul je IBAN in, anders kun je geen deal accepteren.</p>}<button className="btn btn-outline" onClick={() => setEdit(true)}>Profiel aanpassen</button></>
            )}
          </section>
        </>
      )) : (
        <>
          <section><h2>Mijn deals</h2><DealList cfg={cfg} deals={deals.filter(d => d.role === 'sponsor')} empty="Je hebt nog geen vechter gesponsord."/><div style={{ marginTop: '1.25rem' }}><Link to="/sponsoring#vechters" className="btn btn-black">Kies een vechter</Link></div></section>
          <section className="sp-section"><h2>Bedrijfsgegevens</h2><CompanyForm value={company} onSaved={c => setData(d => ({ ...d, company: c }))}/></section>
        </>
      )}
    </div>
  )
}
export default function MinePage() { return <RequireLogin register><Mine/></RequireLogin> }
