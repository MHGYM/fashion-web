/** Contract en factuur als PDF. Alles komt uit de vastgelegde snapshot, zodat
 *  latere profielwijzigingen een bestaand contract nooit veranderen. */
const PDFDocument = require('pdfkit')
const { PLACEMENTS, DAYS } = require('./rules')
const { eur, nlDate } = require('./deals')

const stamp = (v) => new Date(`${String(v).replace(' ', 'T')}Z`).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', dateStyle: 'long', timeStyle: 'short' })

function start(res, filename, title) {
  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title } })
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  doc.pipe(res)
  doc.font('Helvetica-Bold').fontSize(10).text('FIGHTMARKETING', { characterSpacing: 2 })
  doc.moveDown(1.5).fontSize(20).text(title).moveDown(0.8)
  return doc
}
const head = (doc, t) => doc.moveDown(0.7).font('Helvetica-Bold').fontSize(12).text(t).moveDown(0.25).font('Helvetica').fontSize(11)
const line = (doc, k, v) => doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v || '-'))

function contract(res, deal) {
  const s = JSON.parse(deal.snapshot)
  const doc = start(res, `contract-deal-${deal.id}.pdf`, 'Sponsorovereenkomst')
  doc.font('Helvetica').fontSize(11)
  line(doc, 'Contractnummer', `SP-${deal.id}`)

  head(doc, 'Partijen')
  line(doc, 'Platform', `${s.platform.name || 'FightMarketing'}, ${s.platform.address || 'adres volgt'}, KvK ${s.platform.kvk || 'volgt'}`)
  line(doc, 'Sponsor', `${s.sponsor.company}, ${s.sponsor.address}, ${s.sponsor.postal_code} ${s.sponsor.city}, KvK ${s.sponsor.kvk}`)
  line(doc, 'Vechter', s.fighter.legal_name + (s.fighter.name !== s.fighter.legal_name ? ` (${s.fighter.name})` : ''))

  head(doc, 'Afspraak')
  line(doc, 'Uiting', PLACEMENTS[deal.placement])
  line(doc, 'Evenement', `${s.fight.event_name}, ${nlDate(s.fight.event_date)}${s.fight.city ? ', ' + s.fight.city : ''}`)
  line(doc, 'Uitzending of opname', s.fight.broadcast || 'niet opgegeven')
  line(doc, 'Vergoeding vechter', `${eur(deal.amount_cents)}, inclusief eventuele btw`)
  line(doc, 'Servicekosten platform', `${eur(deal.fee_cents)} exclusief btw`)
  line(doc, 'Totaal voor de sponsor', `${eur(deal.total_cents)} inclusief ${eur(deal.vat_cents)} btw`)

  const terms = [
    ['Opzet', 'De sponsor koopt de reclame-uiting bij het platform. Het platform schakelt de vechter in om de uiting te tonen. De sponsor betaalt het platform; het platform betaalt de vechter.'],
    ['Uitvoering', 'De vechter toont het aangeleverde logo duidelijk zichtbaar op de afgesproken plek tijdens het evenement. De vechter regelt en betaalt het drukken of de plaktattoo, tenzij in de deal iets anders staat.'],
    ['Toestemming organisatie', 'De vechter controleert vooraf of de organisatie en de bond de uiting toestaan. Mag het niet, dan annuleert de vechter de deal en krijgt de sponsor het hele bedrag terug.'],
    ['Bewijs', `De vechter levert binnen ${DAYS.proof} dagen na het evenement duidelijke foto's aan, eventueel met een videolink. Zonder bewijs vervalt de vergoeding en krijgt de sponsor het hele bedrag terug.`],
    ['Controle', `De sponsor controleert het bewijs binnen ${DAYS.review} dagen. Reageert de sponsor niet, dan geldt het bewijs als goedgekeurd. Bij een afkeuring met reden beslist het platform op basis van het bewijs.`],
    ['Uitbetaling', 'Na goedkeuring betaalt het platform de vergoeding op de opgegeven rekening van de vechter. De vechter geeft deze inkomsten zelf op bij de Belastingdienst.'],
    ['Annulering', 'Gaat het gevecht niet door of valt de vechter uit, dan vervalt de deal en krijgt de sponsor het hele bedrag terug. De uitslag van het gevecht heeft geen invloed op de vergoeding.'],
    ['Logo', 'De sponsor verklaart het logo te mogen gebruiken en geeft toestemming voor gebruik bij deze uiting. Reclame voor gokken, tabak, vapes, drugs of andere verboden producten is niet toegestaan.'],
    ['Beeldmateriaal', 'De sponsor mag de als bewijs aangeleverde beelden delen op de eigen website en sociale media, met vermelding van de vechter.'],
    ['Recht', 'Op deze overeenkomst is Nederlands recht van toepassing.'],
  ]
  head(doc, 'Voorwaarden')
  terms.forEach(([t, v], i) => doc.font('Helvetica-Bold').text(`${i + 1}. ${t}. `, { continued: true }).font('Helvetica').text(v).moveDown(0.35))

  head(doc, 'Digitaal akkoord')
  line(doc, `Sponsor (${s.sponsor.contact})`, stamp(deal.sponsor_agreed_at))
  line(doc, `Vechter (${s.fighter.legal_name})`, deal.fighter_agreed_at ? stamp(deal.fighter_agreed_at) : 'nog niet akkoord')
  doc.end()
}

function invoice(res, deal, credit) {
  const s = JSON.parse(deal.snapshot)
  const no = `${credit ? 'C' : ''}SP${String(deal.invoice_no).padStart(5, '0')}`
  const sign = credit ? -1 : 1
  const amount = (c) => (sign < 0 ? '-' : '') + eur(c)
  const doc = start(res, `${credit ? 'creditfactuur' : 'factuur'}-${no}.pdf`, credit ? 'Creditfactuur' : 'Factuur')
  doc.font('Helvetica').fontSize(11)
  line(doc, 'Nummer', no)
  line(doc, 'Datum', nlDate(String(credit ? deal.refunded_at : deal.paid_at).slice(0, 10)))
  if (credit) line(doc, 'Hoort bij factuur', `SP${String(deal.invoice_no).padStart(5, '0')}`)

  head(doc, 'Van')
  doc.text(s.platform.name || 'FightMarketing').text(s.platform.address || '').text(`KvK ${s.platform.kvk || '-'}`).text(`Btw ${s.platform.vat || '-'}`)
  head(doc, 'Aan')
  doc.text(s.sponsor.company).text(s.sponsor.address).text(`${s.sponsor.postal_code} ${s.sponsor.city}`).text(`KvK ${s.sponsor.kvk}`)
  if (s.sponsor.vat) doc.text(`Btw ${s.sponsor.vat}`)

  head(doc, 'Omschrijving')
  const row = (t, v, bold) => {
    const y = doc.y
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica')
    const h = doc.heightOfString(t, { width: 350 })
    doc.text(t, 56, y, { width: 350 }).text(v, 420, y, { width: 119, align: 'right' })
    doc.x = 56; doc.y = y + h + 7
  }
  row(`Reclame-uiting: ${PLACEMENTS[deal.placement]}, ${s.fighter.name}, ${s.fight.event_name}, ${nlDate(s.fight.event_date)}`, amount(deal.amount_cents))
  row('Servicekosten', amount(deal.fee_cents))
  row('Subtotaal', amount(Number(deal.amount_cents) + Number(deal.fee_cents)))
  row('Btw 21%', amount(deal.vat_cents))
  row('Totaal', amount(deal.total_cents), true)
  doc.moveDown().font('Helvetica').text(credit ? 'Dit bedrag is teruggestort.' : 'Dit bedrag is voldaan via Mollie.')
  doc.end()
}

module.exports = { contract, invoice }
