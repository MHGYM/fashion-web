/** Levensloop van een sponsordeal. Elke statuswissel is een voorwaardelijke
 *  UPDATE, zodat dubbele webhooks of klikken nooit twee keer iets doen. */
const db = require('../db')
const mollie = require('../services/mollie')
const mail = require('./mail')
const { PLACEMENTS, DAYS, today, addDays } = require('./rules')

const eur = (c) => `€${(Number(c) / 100).toFixed(2).replace('.', ',')}`
const nlDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })

const SELECT = `
  SELECT d.*, f.event_name, f.event_date, f.city AS event_city, f.broadcast,
         p.name AS fighter_name, p.slug AS fighter_slug, p.user_id AS fighter_user_id,
         p.iban, p.iban_name, fu.email AS fighter_email,
         c.company, su.email AS sponsor_email
  FROM sp_deals d
  JOIN sp_fights f    ON f.id = d.fight_id
  JOIN sp_fighters p  ON p.id = d.fighter_id
  JOIN users fu       ON fu.id = p.user_id
  JOIN users su       ON su.id = d.sponsor_user_id
  JOIN sp_companies c ON c.user_id = d.sponsor_user_id`

const rows = async (where = '', args = []) => (await db.execute({ sql: `${SELECT} ${where}`, args })).rows
const get = async (id) => (await rows('WHERE d.id = ?', [id]))[0]

/** Zet status van `from` naar `to`; geeft false als de deal al verder was. */
async function move(id, from, to, set = '', args = []) {
  const list = [].concat(from)
  const r = await db.execute({
    sql: `UPDATE sp_deals SET status = ?${set ? ', ' + set : ''} WHERE id = ? AND status IN (${list.map(() => '?').join(',')})`,
    args: [to, ...args, id, ...list],
  })
  return Number(r.rowsAffected) === 1
}

const label = (d) => `${PLACEMENTS[d.placement]} bij ${d.event_name} (${nlDate(d.event_date)})`

/** Verwerkt de actuele Mollie-status. Betaling te laat of dubbel? Dan meteen terug. */
async function settle(deal, payment) {
  if (payment.status !== 'paid') return
  const cents = Math.round(Number(payment.amount?.value) * 100)
  if (payment.amount?.currency !== 'EUR' || cents !== Number(deal.total_cents)) {
    console.error(`[SPONSOR] bedrag klopt niet voor deal ${deal.id}`)
    return
  }
  const r = await db.execute({
    sql: `UPDATE sp_deals SET status = 'paid', paid_at = datetime('now'), payment_id = ?,
            invoice_no = (SELECT COALESCE(MAX(invoice_no), 0) + 1 FROM sp_deals)
          WHERE id = ? AND status = 'accepted'`,
    args: [payment.id, deal.id],
  })
  if (Number(r.rowsAffected) === 1) {
    await mail.dealMail(deal.fighter_email, deal, 'De sponsor heeft betaald',
      [`${deal.company} heeft betaald voor: ${label(deal)}.`, `Download het logo in de deal en laat het op tijd drukken. Upload na je gevecht het bewijs, dan krijg jij ${eur(deal.amount_cents)}.`])
    await mail.dealMail(deal.sponsor_email, deal, 'Betaling ontvangen',
      [`Je betaling van ${eur(deal.total_cents)} is binnen.`, `${deal.fighter_name} krijgt pas uitbetaald als er bewijs is geleverd. Je contract en factuur staan in de deal.`])
    return
  }
  const now = await get(deal.id)
  if (now.payment_id === payment.id && now.paid_at) return // al verwerkt
  await mollie.refundPayment({ paymentId: payment.id, cents, description: `Sponsordeal ${deal.id} teruggestort`, key: `sp-late-${payment.id}` })
}

/** Zet een betaalde deal op terugstorten en probeert het meteen. */
async function startRefund(deal, from, reason) {
  if (!(await move(deal.id, from, 'refund_due', 'refund_reason = ?', [reason]))) return false
  await tryRefund(await get(deal.id))
  return true
}

async function tryRefund(deal) {
  try {
    await mollie.refundPayment({
      paymentId: deal.payment_id, cents: Number(deal.total_cents),
      description: `Sponsordeal ${deal.id} teruggestort`, key: `sp-refund-${deal.id}`,
    })
  } catch (e) {
    await db.execute({ sql: 'UPDATE sp_deals SET refund_error = ? WHERE id = ?', args: [e.message, deal.id] })
    if (!deal.refund_error) await mail.adminMail(`Terugstorten lukt niet: deal ${deal.id}`, [e.message, 'Het systeem probeert het elk uur opnieuw. Controleer of er genoeg saldo in Mollie staat.'])
    return
  }
  if (!(await move(deal.id, 'refund_due', 'refunded', `refunded_at = datetime('now'), refund_error = NULL`))) return
  await mail.dealMail(deal.sponsor_email, deal, 'Je krijgt je geld terug', [`We hebben ${eur(deal.total_cents)} teruggestort voor: ${label(deal)}.`, `Reden: ${deal.refund_reason}`])
  await mail.dealMail(deal.fighter_email, deal, 'Deal geannuleerd', [`De deal met ${deal.company} is geannuleerd en de sponsor krijgt zijn geld terug.`, `Reden: ${deal.refund_reason}`])
}

async function approve(deal, from, auto = false) {
  if (!(await move(deal.id, from, 'approved', `approved_at = datetime('now')`))) return false
  await mail.dealMail(deal.fighter_email, deal, 'Je bewijs is goedgekeurd',
    [auto ? 'De sponsor heeft niet op tijd gereageerd, dus je bewijs is automatisch goedgekeurd.' : 'Je bewijs is goedgekeurd.', `${eur(deal.amount_cents)} staat klaar voor uitbetaling.`])
  await mail.adminMail(`Uitbetaling klaar: ${deal.fighter_name}`, [`${eur(deal.amount_cents)} voor ${label(deal)}.`])
  return true
}

/** Stuurt een herinnering hoogstens één keer. */
async function once(deal, key, fn) {
  const r = await db.execute({
    sql: `UPDATE sp_deals SET reminders = reminders || ? WHERE id = ? AND instr(reminders, ?) = 0`,
    args: [`${key};`, deal.id, `${key};`],
  })
  if (Number(r.rowsAffected) === 1) await fn()
}

let running = false
/** Draait elk uur: verlopen, herinneren, automatisch goedkeuren en terugstorten. */
async function tick() {
  if (running) return
  running = true
  try {
    const t = today()
    const safe = async (d, fn) => { try { await fn(d) } catch (e) { console.error(`[SPONSOR] deal ${d.id}:`, e.message) } }

    for (const d of await rows(`WHERE d.status = 'proposed' AND (d.created_at < datetime('now', ?) OR f.event_date <= ?)`, [`-${DAYS.answer} days`, t]))
      await safe(d, async () => {
        if (await move(d.id, 'proposed', 'expired'))
          await mail.dealMail(d.sponsor_email, d, 'Je voorstel is verlopen', [`${d.fighter_name} heeft niet op tijd gereageerd. Je hebt niets betaald.`])
      })

    for (const d of await rows(`WHERE d.status = 'accepted'`))
      await safe(d, async () => {
        // Eerst Mollie vragen: een gemiste webhook mag geen betaalde deal laten verlopen
        const payment = d.payment_id && await mollie.getPayment(d.payment_id)
        if (payment?.status === 'paid') return settle(d, payment)
        if (d.event_date <= t) {
          if (await move(d.id, 'accepted', 'expired'))
            await mail.dealMail(d.fighter_email, d, 'Deal verlopen', [`${d.company} heeft niet op tijd betaald. Zet het logo niet op je shirt of lichaam.`])
        } else if (addDays(String(d.fighter_agreed_at).slice(0, 10), 2) <= t) {
          await once(d, 'pay', () => mail.dealMail(d.sponsor_email, d, 'Je deal wacht op betaling', [`${d.fighter_name} heeft ja gezegd. Betaal op tijd, dan kan het logo nog gedrukt worden.`], 'Betalen'))
        }
      })

    for (const d of await rows(`WHERE d.status = 'paid' AND f.event_date < ?`, [t]))
      await safe(d, async () => {
        if (addDays(d.event_date, DAYS.proof) < t) return startRefund(d, 'paid', `Geen bewijs ontvangen binnen ${DAYS.proof} dagen na het gevecht.`)
        const text = [`Upload je foto's of videolink van ${d.event_name}. Zonder bewijs voor ${nlDate(addDays(d.event_date, DAYS.proof))} gaat het geld terug naar de sponsor.`]
        if (addDays(d.event_date, 7) <= t) await once(d, 'proof7', () => mail.dealMail(d.fighter_email, d, 'Laatste herinnering: upload je bewijs', text, 'Bewijs uploaden'))
        else await once(d, 'proof1', () => mail.dealMail(d.fighter_email, d, 'Upload je bewijs en krijg betaald', text, 'Bewijs uploaden'))
      })

    for (const d of await rows(`WHERE d.status = 'proof' AND d.proof_at < datetime('now', ?)`, [`-${DAYS.review} days`]))
      await safe(d, () => approve(d, 'proof', true))

    for (const d of await rows(`WHERE d.status = 'refund_due'`)) await safe(d, tryRefund)
    await sendAlerts()
  } finally { running = false }
}

/** Dagelijkse mail met nieuwe gevechten, alleen naar sponsors die dat aanvinkten. */
async function sendAlerts() {
  const jwt = require('jsonwebtoken')
  const { APP_URL } = require('../config')
  const list = (await db.execute(`
    SELECT c.user_id, c.alerts_sent_at, u.email FROM sp_companies c JOIN users u ON u.id = c.user_id
    WHERE c.alerts = 1 AND c.alerts_sent_at < datetime('now', '-1 day')`)).rows
  for (const s of list) {
    const fights = (await db.execute({
      sql: `SELECT f.event_name, f.event_date, p.name FROM sp_fights f JOIN sp_fighters p ON p.id = f.fighter_id
            WHERE f.active = 1 AND p.active = 1 AND f.event_date > ? AND f.created_at > ? ORDER BY f.event_date LIMIT 10`,
      args: [today(), s.alerts_sent_at],
    })).rows
    if (!fights.length) continue
    await db.execute({ sql: `UPDATE sp_companies SET alerts_sent_at = datetime('now') WHERE user_id = ?`, args: [s.user_id] })
    const token = jwt.sign({ unsub: Number(s.user_id) }, process.env.JWT_SECRET)
    await mail.send(s.email, 'Nieuwe vechters zoeken een sponsor',
      fights.map(f => `${f.name}: ${f.event_name}, ${nlDate(f.event_date)}`), '/sponsoring', 'Bekijk de vechters',
      `<p style="font-size:12px;color:#888"><a href="${APP_URL}/sponsoring/afmelden?token=${token}" style="color:#888">Afmelden voor deze mails</a></p>`)
  }
}

module.exports = { get, rows, move, settle, startRefund, approve, tick, label, eur, nlDate }
