import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import api from '../../api'
import usePageTitle from '../../hooks/usePageTitle'
import { errText, useConfig, Loading, ErrorLine } from './shared'

export default function TermsPage() {
  usePageTitle('Voorwaarden sponsoring')
  const cfg = useConfig()
  if (!cfg) return <Loading/>
  const items = [
    ['Hoe het werkt', 'De sponsor koopt de reclame-uiting bij FightMarketing. Wij schakelen de vechter in. De sponsor betaalt ons en wij betalen de vechter.'],
    ['Wie mag meedoen', 'Vechters moeten 18 jaar of ouder zijn. Sponsors moeten bij de KvK staan ingeschreven.'],
    ['Kosten', `Voor vechters is het gratis. De sponsor betaalt ${cfg.fee_pct}% servicekosten en btw bovenop de prijs van de vechter.`],
    ['Uitvoering', 'De vechter toont het logo duidelijk zichtbaar op de afgesproken plek en regelt en betaalt het drukken of de plaktattoo.'],
    ['Toestemming', 'De vechter controleert vooraf of de organisatie en de bond de uiting toestaan. Mag het niet, dan vervalt de deal en krijgt de sponsor het hele bedrag terug.'],
    ['Bewijs', `De vechter levert binnen ${cfg.days.proof} dagen na het evenement foto's, eventueel met een videolink. Zonder bewijs krijgt de sponsor het hele bedrag terug.`],
    ['Controle', `De sponsor controleert het bewijs binnen ${cfg.days.review} dagen. Zonder reactie geldt het als goedgekeurd. Bij een geschil beslist FightMarketing op basis van het bewijs.`],
    ['Uitbetaling en belasting', 'Na goedkeuring maken wij de vergoeding over. De vechter geeft de inkomsten zelf op bij de Belastingdienst.'],
    ['Annulering', 'Gaat het gevecht niet door, dan krijgt de sponsor het hele bedrag terug. De uitslag telt niet mee.'],
    ['Wat niet mag', 'Reclame voor gokken, tabak, vapes, drugs of andere verboden producten. Wij kunnen profielen en deals verwijderen die hier niet aan voldoen.'],
    ['Logo en beelden', 'De sponsor mag het logo gebruiken en staat gebruik bij de uiting toe. De sponsor mag de bewijsbeelden delen met vermelding van de vechter.'],
  ]
  return <div className="sp sp-narrow"><h1 style={{ marginBottom: '2rem' }}>Voorwaarden sponsoring</h1>{items.map(([t, v]) => <section key={t} style={{ marginBottom: '1.5rem' }}><h3>{t}</h3><p>{v}</p></section>)}</div>
}

export function UnsubscribePage() {
  usePageTitle('Afmelden')
  const [params] = useSearchParams()
  const [state, setState] = useState({})
  const go = () => api.post('/sponsoring/unsubscribe', { token: params.get('token') }).then(() => setState({ ok: true })).catch(e => setState({ error: errText(e) }))
  return (
    <div className="sp-empty">
      {state.ok ? 'Je bent afgemeld. Je krijgt geen mails meer over nieuwe gevechten.' : <><p>Wil je geen mails meer over nieuwe gevechten?</p><br/><button className="btn btn-black" onClick={go}>Afmelden</button></>}
      <ErrorLine>{state.error}</ErrorLine>
    </div>
  )
}
