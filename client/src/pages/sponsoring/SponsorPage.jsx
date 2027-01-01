import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import api from '../../api'
import usePageTitle from '../../hooks/usePageTitle'
import { eur, day, useConfig, Loading } from './shared'

export default function SponsorPage() {
  usePageTitle('Sponsor een vechter')
  const cfg = useConfig()
  const [list, setList] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { api.get('/sponsoring/fighters').then(r => setList(r.data)).catch(() => setFailed(true)) }, [])

  return (
    <>
      <section className="sp-hero">
        <div className="sp-hero-inner">
          <h1>Jouw logo in de ring</h1>
          <p>Bedrijven sponsoren een vechter op het shirt, de short of met een plaktattoo op de rug. De vechter krijgt pas betaald als er bewijs is.</p>
          <div className="sp-actions">
            <a href="#vechters" className="btn sp-gold">Kies een vechter</a>
            <Link to="/sponsoring/mijn?tab=vechter" className="btn btn-outline">Ik ben vechter</Link>
          </div>
        </div>
      </section>

      <div className="sp">
        <div className="sp-two">
          <section>
            <h2>Voor bedrijven</h2>
            <ol className="sp-steps">
              <li>Kies een vechter, een gevecht en een plek voor je logo.</li>
              <li>Zegt de vechter ja, dan staat het contract klaar en betaal je online.</li>
              <li>Na het gevecht zie je de foto's en video. Klopt het, dan betalen wij de vechter.</li>
              <li>Geen bewijs? Dan krijg je al je geld terug.</li>
            </ol>
          </section>
          <section>
            <h2>Voor vechters</h2>
            <ol className="sp-steps">
              <li>Maak gratis een profiel en zet je volgende gevecht erop.</li>
              <li>Bepaal zelf je prijs per plek. Die krijg je helemaal.</li>
              <li>Sponsor gevonden? Zet het logo op je shirt of rug en vecht.</li>
              <li>Upload je bewijs en krijg je geld op je rekening.</li>
            </ol>
          </section>
        </div>

        <section className="sp-section sp-tax">
          <h2>Sponsoring is reclame</h2>
          <p>Sponsor je om je bedrijf bekend te maken, dan zijn de kosten in principe volledig aftrekbaar van je winst. Je krijgt een contract, een factuur met btw en beeldbewijs voor je administratie. Twijfel je over jouw situatie, vraag het je boekhouder.</p>
        </section>

        <section className="sp-section" id="vechters">
          <h2>Vechters die een sponsor zoeken</h2>
          {failed ? <div className="sp-empty">De vechters laden nu niet. Ververs de pagina.</div>
            : !list ? <Loading/>
            : !list.length ? (
              <div className="sp-empty">
                <p>Hier komen de eerste vechters. Sta jij binnenkort in de ring?</p><br/>
                <Link to="/sponsoring/mijn?tab=vechter" className="btn btn-black">Meld je gratis aan</Link>
              </div>
            ) : (
              <div className="sp-grid">
                {list.map(f => (
                  <Link key={f.id} to={`/sponsoring/vechter/${f.slug}`} className="sp-fighter">
                    <div className="sp-photo" style={f.photo_url ? { backgroundImage: `url(${f.photo_url})` } : undefined}>{!f.photo_url && f.name[0]}</div>
                    <h3>{f.name}</h3>
                    <p>{f.discipline}, {f.level}{f.city ? `, ${f.city}` : ''}</p>
                    {f.next_date ? <><p>{day(f.next_date)}</p><p className="sp-from">Vanaf {eur(f.from_cents)}</p></> : <p>Nog geen gevecht gepland</p>}
                  </Link>
                ))}
              </div>
            )}
          {cfg && <p className="sp-muted" style={{ marginTop: '2rem', fontSize: '0.88rem' }}>Prijzen zijn exclusief {cfg.fee_pct}% servicekosten en btw. Het totaal zie je voordat je iets afspreekt.</p>}
        </section>
      </div>
    </>
  )
}
