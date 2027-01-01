const jwt = require('jsonwebtoken')
const db = require('../db')
const mollie = require('../services/mollie')
const { APP_URL } = require('../config')
const { isStr, optStr, isInt, bad } = require('../middleware/validate')
const R = require('../sponsoring/rules')
const D = require('../sponsoring/deals')
const mail = require('../sponsoring/mail')
const pdf = require('../sponsoring/pdf')
const { isUpload } = require('../sponsoring/upload')

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
const one = async (sql, args = []) => (await db.execute({ sql, args })).rows[0]
const all = async (sql, args = []) => (await db.execute({ sql, args })).rows
const str = (v) => (typeof v === 'string' && v.trim()) || null

// Simuleren kan nooit op de live site, ook niet als de Mollie-sleutel ontbreekt
const canMock  = () => !mollie.isLive() && process.env.NODE_ENV !== 'production'
const payReady = () => canMock() || (mollie.isLive() && R.companyReady())

const SPOT_TAKEN = `('accepted','paid','proof','disputed','approved','paid_out')`

const config = (req, res) => res.json({
  placements: R.PLACEMENTS, fee_pct: R.FEE_PCT, days: R.DAYS,
  min_cents: R.MIN_CENTS, max_cents: R.MAX_CENTS, mock: canMock(), pay_ready: payReady(),
})

// ── Openbaar ─────────────────────────────────────────────────────────────────
// Kolommen expliciet: geboortedatum, IBAN en e-mail mogen hier nooit uit lekken
const PUBLIC = `p.id, p.slug, p.name, p.discipline, p.level, p.weight_class, p.record, p.gym, p.city, p.bio, p.photo_url, p.instagram, p.followers`

const openFights = async (fighterId) => {
  const fights = await all(`SELECT id, event_name, event_date, city, broadcast, audience FROM sp_fights
    WHERE fighter_id = ? AND active = 1 AND event_date > ? ORDER BY event_date`, [fighterId, R.today()])
  for (const f of fights) {
    f.offers = (await all(`SELECT o.placement, o.amount_cents, EXISTS(
        SELECT 1 FROM sp_deals d WHERE d.fight_id = o.fight_id AND d.placement = o.placement AND d.status IN ${SPOT_TAKEN}) AS taken
      FROM sp_offers o WHERE o.fight_id = ? ORDER BY o.amount_cents`, [f.id]))
      .map(o => ({ ...o, taken: !!o.taken, ...R.priceFor(Number(o.amount_cents)) }))
  }
  return fights
}

const listFighters = wrap(async (req, res) => {
  res.json(await all(`
    SELECT ${PUBLIC},
      (SELECT MIN(f.event_date) FROM sp_fights f WHERE f.fighter_id = p.id AND f.active = 1 AND f.event_date > ?1) AS next_date,
      (SELECT MIN(o.amount_cents) FROM sp_offers o JOIN sp_fights f ON f.id = o.fight_id
        WHERE f.fighter_id = p.id AND f.active = 1 AND f.event_date > ?1) AS from_cents
    FROM sp_fighters p WHERE p.active = 1
    ORDER BY next_date IS NULL, next_date LIMIT 200`, [R.today()]))
})

const getFighter = wrap(async (req, res) => {
  const p = await one(`SELECT ${PUBLIC} FROM sp_fighters p WHERE p.slug = ? AND p.active = 1`, [req.params.slug])
  if (!p) return res.status(404).json({ error: 'Vechter niet gevonden.' })
  res.json({ ...p, fights: await openFights(p.id) })
})

// ── Eigen profiel ────────────────────────────────────────────────────────────
const mine = wrap(async (req, res) => {
  const fighter = await one('SELECT * FROM sp_fighters WHERE user_id = ?', [req.user.id])
  const company = await one('SELECT * FROM sp_companies WHERE user_id = ?', [req.user.id])
  const deals = (await D.rows('WHERE d.sponsor_user_id = ? OR p.user_id = ? ORDER BY d.id DESC', [req.user.id, req.user.id]))
    .map(d => view(d, req.user))
  res.json({ fighter: fighter || null, company: company || null, fights: fighter ? await openFights(fighter.id) : [], deals })
})

const saveFighter = wrap(async (req, res) => {
  const b = req.body
  if (!isStr(b.name, 80)) return bad(res, 'Vul je naam of vechtersnaam in.')
  if (!R.isDate(b.birth_date)) return bad(res, 'Vul je geboortedatum in.')
  if (!R.isAdult(b.birth_date)) return bad(res, 'Je moet 18 jaar of ouder zijn om sponsordeals te sluiten.')
  if (!isStr(b.discipline, 40) || !isStr(b.level, 40)) return bad(res, 'Kies je vechtsport en niveau.')
  for (const k of ['weight_class', 'record', 'gym', 'city']) if (!optStr(b[k], 80)) return bad(res, 'Een van de velden is te lang.')
  if (!optStr(b.bio, 1000)) return bad(res, 'Je verhaal mag maximaal 1000 tekens zijn.')
  if (b.photo_url && !isUpload(b.photo_url)) return bad(res, 'Upload je foto opnieuw.')
  const insta = String(b.instagram || '').trim().replace(/^@/, '')
  if (insta && !/^[a-zA-Z0-9._]{1,30}$/.test(insta)) return bad(res, 'Vul alleen je Instagram-naam in, zonder link.')
  if (!isInt(b.followers || 0, 0, 1e9)) return bad(res, 'Vul het aantal volgers in als getal.')
  const iban = R.cleanIban(b.iban)
  if (iban && !R.isIban(iban)) return bad(res, 'Dit IBAN klopt niet.')
  if (iban && !isStr(b.iban_name, 80)) return bad(res, 'Vul de naam van de rekeninghouder in.')

  if (!iban && await one(`SELECT d.id FROM sp_deals d JOIN sp_fighters p ON p.id = d.fighter_id
      WHERE p.user_id = ? AND d.status IN ('accepted','paid','proof','disputed','approved')`, [req.user.id]))
    return bad(res, 'Je hebt lopende deals, dus je IBAN moet ingevuld blijven.')

  const cols = ['name', 'birth_date', 'discipline', 'level', 'weight_class', 'record', 'gym', 'city', 'bio', 'photo_url', 'instagram', 'followers', 'iban', 'iban_name']
  const vals = [b.name.trim(), b.birth_date, b.discipline.trim(), b.level.trim(), str(b.weight_class), str(b.record), str(b.gym), str(b.city), str(b.bio),
    b.photo_url || null, insta || null, Number(b.followers || 0), iban || null, str(b.iban_name)]
  const base = b.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vechter'
  await db.execute({
    sql: `INSERT INTO sp_fighters (user_id, slug, ${cols.join(',')}) VALUES (?,?,${cols.map(() => '?').join(',')})
          ON CONFLICT(user_id) DO UPDATE SET ${cols.map(c => `${c} = excluded.${c}`).join(', ')}`,
    args: [req.user.id, `${base}-${req.user.id}`, ...vals],
  })
  res.json(await one('SELECT * FROM sp_fighters WHERE user_id = ?', [req.user.id]))
})

const saveCompany = wrap(async (req, res) => {
  const b = req.body
  if (!isStr(b.company, 120)) return bad(res, 'Vul je bedrijfsnaam in.')
  if (!/^\d{8}$/.test(String(b.kvk || '').trim())) return bad(res, 'Een KvK-nummer heeft 8 cijfers.')
  if (!isStr(b.address, 160) || !isStr(b.postal_code, 12) || !isStr(b.city, 80)) return bad(res, 'Vul je volledige adres in voor de factuur.')
  if (!optStr(b.vat, 20)) return bad(res, 'Dit btw-nummer is te lang.')
  if (b.website && !R.isHttpUrl(b.website)) return bad(res, 'Vul je website in met https:// ervoor.')
  const args = [b.company.trim(), String(b.kvk).trim(), str(b.vat), b.address.trim(), b.postal_code.trim(), b.city.trim(), str(b.website), b.alerts === true ? 1 : 0]
  await db.execute({
    sql: `INSERT INTO sp_companies (user_id, company, kvk, vat, address, postal_code, city, website, alerts) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET company=excluded.company, kvk=excluded.kvk, vat=excluded.vat, address=excluded.address,
            postal_code=excluded.postal_code, city=excluded.city, website=excluded.website, alerts=excluded.alerts`,
    args: [req.user.id, ...args],
  })
  res.json(await one('SELECT * FROM sp_companies WHERE user_id = ?', [req.user.id]))
})

const unsubscribe = wrap(async (req, res) => {
  let id
  try { id = jwt.verify(String(req.body.token || ''), process.env.JWT_SECRET).unsub } catch { /* ongeldig */ }
  if (!id) return bad(res, 'Deze afmeldlink werkt niet.')
  await db.execute({ sql: 'UPDATE sp_companies SET alerts = 0 WHERE user_id = ?', args: [id] })
  res.json({ ok: true })
})

// ── Gevechten ────────────────────────────────────────────────────────────────
const addFight = wrap(async (req, res) => {
  const fighter = await one('SELECT * FROM sp_fighters WHERE user_id = ? AND active = 1', [req.user.id])
  if (!fighter) return bad(res, 'Maak eerst je vechtersprofiel aan.')
  const b = req.body
  if (!isStr(b.event_name, 120)) return bad(res, 'Vul de naam van het evenement in.')
  if (!R.isDate(b.event_date) || b.event_date <= R.today()) return bad(res, 'Kies een datum in de toekomst.')
  // Mollie kan een betaling niet onbeperkt terugstorten: houd de looptijd kort
  if (b.event_date > R.addDays(R.today(), 180)) return bad(res, 'Zet je gevecht er maximaal 6 maanden van tevoren op.')
  if (!optStr(b.city, 80) || !optStr(b.broadcast, 120)) return bad(res, 'Een van de velden is te lang.')
  if (!isInt(b.audience || 0, 0, 1e7)) return bad(res, 'Vul het aantal bezoekers in als getal.')
  const offers = Array.isArray(b.offers) ? b.offers : []
  const seen = new Set()
  for (const o of offers) {
    if (!o || !Object.hasOwn(R.PLACEMENTS, o.placement) || seen.has(o.placement)) return bad(res, 'Ongeldige sponsorplek.')
    if (!isInt(o.amount_cents, R.MIN_CENTS, R.MAX_CENTS)) return bad(res, `Een prijs ligt tussen ${D.eur(R.MIN_CENTS)} en ${D.eur(R.MAX_CENTS)}.`)
    seen.add(o.placement)
  }
  if (!offers.length) return bad(res, 'Kies minstens één sponsorplek met een prijs.')

  const tx = await db.transaction('write')
  try {
    const f = await tx.execute({
      sql: 'INSERT INTO sp_fights (fighter_id, event_name, event_date, city, broadcast, audience) VALUES (?,?,?,?,?,?) RETURNING id',
      args: [fighter.id, b.event_name.trim(), b.event_date, str(b.city), str(b.broadcast), Number(b.audience || 0)],
    })
    for (const o of offers) await tx.execute({
      sql: 'INSERT INTO sp_offers (fight_id, placement, amount_cents) VALUES (?,?,?)',
      args: [f.rows[0].id, o.placement, Number(o.amount_cents)],
    })
    await tx.commit()
  } finally { tx.close() }
  res.status(201).json({ fights: await openFights(fighter.id) })
})

const removeFight = wrap(async (req, res) => {
  const f = await one('SELECT f.* FROM sp_fights f JOIN sp_fighters p ON p.id = f.fighter_id WHERE f.id = ? AND p.user_id = ?', [req.params.id, req.user.id])
  if (!f) return res.status(404).json({ error: 'Gevecht niet gevonden.' })
  const open = await one(`SELECT id FROM sp_deals WHERE fight_id = ? AND status IN ('proposed','accepted','paid','proof','disputed')`, [f.id])
  if (open) return bad(res, 'Er lopen nog deals voor dit gevecht. Rond die eerst af of annuleer ze.')
  await db.execute({ sql: 'UPDATE sp_fights SET active = 0 WHERE id = ?', args: [f.id] })
  res.json({ ok: true })
})

// ── Deals ────────────────────────────────────────────────────────────────────
const isFighter = (d, u) => Number(d.fighter_user_id) === Number(u.id)
const isSponsor = (d, u) => Number(d.sponsor_user_id) === Number(u.id)

/** Wat een gebruiker van een deal mag zien: geen IBAN, IP of e-mail van de ander. */
function view(d, u) {
  const admin = u.role === 'admin'
  const out = { ...d, proof_files: JSON.parse(d.proof_files || '[]'), role: isFighter(d, u) ? 'fighter' : isSponsor(d, u) ? 'sponsor' : 'admin' }
  out.has_invoice = !!d.invoice_no && out.role !== 'fighter'
  for (const k of ['snapshot', 'sponsor_ip', 'fighter_ip', 'reminders', 'payment_id']) delete out[k]
  if (!admin) for (const k of ['iban', 'iban_name', 'fighter_email', 'sponsor_email', 'refund_error', 'sponsor_user_id', 'fighter_user_id']) delete out[k]
  return out
}

/** Laadt de deal en controleert wie er mag handelen. */
const withDeal = (roles, fn) => wrap(async (req, res) => {
  const d = await D.get(req.params.id)
  const ok = d && ((roles.includes('fighter') && isFighter(d, req.user)) || (roles.includes('sponsor') && isSponsor(d, req.user)) ||
    (roles.includes('admin') && req.user.role === 'admin'))
  if (!ok) return res.status(404).json({ error: 'Deal niet gevonden.' })
  await fn(req, res, d)
})
const reply = async (req, res, id) => res.json(view(await D.get(id), req.user))
const stale = (res) => res.status(409).json({ error: 'Deze deal is ondertussen gewijzigd. Ververs de pagina.' })

const propose = wrap(async (req, res) => {
  const b = req.body
  const company = await one('SELECT * FROM sp_companies WHERE user_id = ?', [req.user.id])
  if (!company) return bad(res, 'Vul eerst je bedrijfsgegevens in.')
  const fight = await one(`SELECT f.*, p.user_id AS fighter_user_id, p.name AS fighter_name, u.first_name, u.last_name, u.email AS fighter_email
    FROM sp_fights f JOIN sp_fighters p ON p.id = f.fighter_id JOIN users u ON u.id = p.user_id
    WHERE f.id = ? AND f.active = 1 AND p.active = 1 AND f.event_date > ?`, [Number(b.fight_id) || 0, R.today()])
  if (!fight) return bad(res, 'Dit gevecht is niet meer beschikbaar.')
  if (Number(fight.fighter_user_id) === Number(req.user.id)) return bad(res, 'Je kunt jezelf niet sponsoren.')
  const offer = await one('SELECT * FROM sp_offers WHERE fight_id = ? AND placement = ?', [fight.id, String(b.placement || '')])
  if (!offer) return bad(res, 'Deze sponsorplek bestaat niet.')
  if (await one(`SELECT id FROM sp_deals WHERE fight_id = ? AND placement = ? AND status IN ${SPOT_TAKEN}`, [fight.id, offer.placement]))
    return bad(res, 'Deze plek is net vergeven.')
  if (await one(`SELECT id FROM sp_deals WHERE fight_id = ? AND placement = ? AND sponsor_user_id = ? AND status = 'proposed'`, [fight.id, offer.placement, req.user.id]))
    return bad(res, 'Je hebt voor deze plek al een voorstel gedaan.')
  // De prijs die de sponsor zag moet de prijs zijn waar hij akkoord op geeft
  if (Number(b.amount_cents) !== Number(offer.amount_cents)) return bad(res, 'De prijs is gewijzigd. Ververs de pagina.')
  if (!isUpload(b.logo_url)) return bad(res, 'Upload je logo.')
  if (!optStr(b.message, 500)) return bad(res, 'Je bericht mag maximaal 500 tekens zijn.')
  if (b.agree !== true) return bad(res, 'Ga akkoord met de overeenkomst.')

  const me = await one('SELECT first_name, last_name, email FROM users WHERE id = ?', [req.user.id])
  const snapshot = {
    platform: R.company(),
    sponsor: { company: company.company, kvk: company.kvk, vat: company.vat, address: company.address, postal_code: company.postal_code, city: company.city, contact: `${me.first_name} ${me.last_name}` },
    fighter: { name: fight.fighter_name, legal_name: `${fight.first_name} ${fight.last_name}` },
    fight: { event_name: fight.event_name, event_date: fight.event_date, city: fight.city, broadcast: fight.broadcast },
  }
  const p = R.priceFor(Number(offer.amount_cents))
  const r = await db.execute({
    sql: `INSERT INTO sp_deals (fight_id, fighter_id, sponsor_user_id, placement, amount_cents, fee_cents, vat_cents, total_cents, logo_url, message, snapshot, sponsor_agreed_at, sponsor_ip)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,datetime('now'),?) RETURNING id`,
    args: [fight.id, fight.fighter_id, req.user.id, offer.placement, p.amount_cents, p.fee_cents, p.vat_cents, p.total_cents, b.logo_url, str(b.message), JSON.stringify(snapshot), req.ip || null],
  })
  const d = await D.get(r.rows[0].id)
  mail.dealMail(d.fighter_email, d, 'Een sponsor wil jou!', [`${d.company} biedt ${D.eur(d.amount_cents)} voor: ${D.label(d)}.`, `Reageer binnen ${R.DAYS.answer} dagen.`], 'Bekijk het voorstel').catch(() => {})
  res.status(201).json(view(d, req.user))
})

const getDeal = withDeal(['fighter', 'sponsor', 'admin'], async (req, res, d) => {
  // Zonder bereikbare webhook (of als die te laat is) halen we de status zelf op
  if (d.status === 'accepted' && d.payment_id) {
    try { const p = await mollie.getPayment(d.payment_id); if (p) await D.settle(d, p) } catch { /* Mollie even niet bereikbaar */ }
  }
  await reply(req, res, d.id)
})

const accept = withDeal(['fighter'], async (req, res, d) => {
  if (req.body.agree !== true) return bad(res, 'Ga akkoord met de overeenkomst.')
  if (req.body.allowed !== true) return bad(res, 'Bevestig dat de organisatie deze sponsoruiting toestaat.')
  if (!d.iban) return bad(res, 'Vul eerst je IBAN in bij je profiel, anders kunnen we je niet uitbetalen.')
  if (d.event_date <= R.today()) return bad(res, 'Dit gevecht is al geweest.')
  let ok
  try { ok = await D.move(d.id, 'proposed', 'accepted', `fighter_agreed_at = datetime('now'), fighter_ip = ?`, [req.ip || null]) }
  catch (e) {
    if (/UNIQUE|constraint/i.test(e.message)) return bad(res, 'Deze plek is al aan een andere sponsor vergeven.')
    throw e
  }
  if (!ok) return stale(res)
  mail.dealMail(d.sponsor_email, d, `${d.fighter_name} zegt ja!`, [`Je voorstel is geaccepteerd: ${D.label(d)}.`, `Betaal ${D.eur(d.total_cents)} om de deal vast te leggen. De vechter krijgt pas geld als er bewijs is.`], 'Betalen').catch(() => {})
  // Andere voorstellen voor dezelfde plek vervallen meteen
  for (const o of await D.rows(`WHERE d.fight_id = ? AND d.placement = ? AND d.status = 'proposed'`, [d.fight_id, d.placement]))
    if (await D.move(o.id, 'proposed', 'declined')) mail.dealMail(o.sponsor_email, o, 'Deze plek is vergeven', [`${o.fighter_name} koos een andere sponsor voor: ${D.label(o)}. Je hebt niets betaald.`]).catch(() => {})
  await reply(req, res, d.id)
})

const decline = withDeal(['fighter'], async (req, res, d) => {
  if (!(await D.move(d.id, 'proposed', 'declined'))) return stale(res)
  mail.dealMail(d.sponsor_email, d, 'Voorstel afgewezen', [`${d.fighter_name} gaat niet in op je voorstel. Je hebt niets betaald.`]).catch(() => {})
  await reply(req, res, d.id)
})

/** Vóór betaling mag iedereen stoppen; daarna alleen de vechter (gevecht gaat niet door). */
const cancel = withDeal(['fighter', 'sponsor'], async (req, res, d) => {
  const fighter = isFighter(d, req.user)
  if (await D.move(d.id, fighter ? ['accepted'] : ['proposed', 'accepted'], 'cancelled')) {
    mail.dealMail(fighter ? d.sponsor_email : d.fighter_email, d, 'Deal geannuleerd', [`${fighter ? d.fighter_name : d.company} heeft de deal geannuleerd. Er is niets betaald.`]).catch(() => {})
    return reply(req, res, d.id)
  }
  if (!fighter || d.status !== 'paid') return stale(res)
  if (!isStr(req.body.reason, 500)) return bad(res, 'Vertel de sponsor waarom het niet doorgaat.')
  if (!(await D.startRefund(d, 'paid', req.body.reason.trim()))) return stale(res)
  await reply(req, res, d.id)
})

const pay = withDeal(['sponsor'], async (req, res, d) => {
  if (d.status !== 'accepted') return stale(res)
  if (d.event_date <= R.today()) return bad(res, 'Dit gevecht is al geweest.')
  if (!payReady()) return res.status(503).json({ error: 'Betalen staat nog niet aan. We mailen je zodra het kan.' })
  if (canMock()) return res.json({ mock: true })
  if (d.payment_id) {
    const old = await mollie.getPayment(d.payment_id)
    if (old?.status === 'paid') { await D.settle(d, old); return res.json({ paid: true }) }
    if (old?.status === 'open' && old._links?.checkout) return res.json({ url: old._links.checkout.href })
    if (old?.status === 'pending') return bad(res, 'Je betaling wordt nog verwerkt. Kijk over een paar minuten opnieuw.')
  }
  const p = await mollie.createDealPayment({
    cents: Number(d.total_cents), description: `Sponsordeal ${d.id} ${d.fighter_name}`.slice(0, 120),
    redirectUrl: `${APP_URL}/sponsoring/deal/${d.id}?betaald=1`, dealId: Number(d.id),
  })
  await db.execute({ sql: 'UPDATE sp_deals SET payment_id = ? WHERE id = ?', args: [p.id, d.id] })
  res.json({ url: p._links.checkout.href })
})

const mockPay = withDeal(['sponsor'], async (req, res, d) => {
  if (!canMock()) return res.status(403).json({ error: 'Simuleren kan hier niet.' })
  if (d.status !== 'accepted') return stale(res)
  await D.settle(d, { id: `mock_sp_${d.id}`, status: 'paid', amount: { currency: 'EUR', value: (Number(d.total_cents) / 100).toFixed(2) } })
  await reply(req, res, d.id)
})

const webhook = wrap(async (req, res) => {
  const id = req.body?.id
  if (!/^tr_[A-Za-z0-9]+$/.test(String(id || ''))) return res.status(400).send('missing id')
  const payment = await mollie.getPayment(id)
  const d = payment?.metadata?.deal_id && await D.get(payment.metadata.deal_id)
  if (d) await D.settle(d, payment) // fout hier geeft 500, dan probeert Mollie het opnieuw
  res.send('ok')
})

const proof = withDeal(['fighter'], async (req, res, d) => {
  const b = req.body
  if (!['paid', 'disputed'].includes(d.status)) return stale(res)
  if (d.event_date > R.today()) return bad(res, 'Je kunt bewijs uploaden vanaf de dag van je gevecht.')
  const files = Array.isArray(b.files) ? b.files : []
  if (files.length > 6 || !files.every(isUpload)) return bad(res, 'Upload maximaal 6 foto\'s.')
  if (b.url && !R.isHttpUrl(b.url)) return bad(res, 'De videolink moet met https:// beginnen.')
  if (!files.length) return bad(res, 'Voeg minstens één foto toe waarop het logo te zien is.')
  if (!optStr(b.note, 500)) return bad(res, 'Je toelichting mag maximaal 500 tekens zijn.')
  if (!(await D.move(d.id, ['paid', 'disputed'], 'proof', `proof_files = ?, proof_url = ?, proof_note = ?, proof_at = datetime('now')`, [JSON.stringify(files), str(b.url), str(b.note)]))) return stale(res)
  mail.dealMail(d.sponsor_email, d, 'Het bewijs staat klaar', [`${d.fighter_name} heeft bewijs geüpload van ${D.label(d)}.`, `Controleer het binnen ${R.DAYS.review} dagen. Daarna keuren we het automatisch goed.`], 'Bekijk het bewijs').catch(() => {})
  await reply(req, res, d.id)
})

const approveDeal = withDeal(['sponsor'], async (req, res, d) => {
  if (!(await D.approve(d, ['proof', 'disputed']))) return stale(res)
  await reply(req, res, d.id)
})

const dispute = withDeal(['sponsor'], async (req, res, d) => {
  if (!isStr(req.body.reason, 500)) return bad(res, 'Leg kort uit wat er niet klopt.')
  if (!(await D.move(d.id, 'proof', 'disputed', 'dispute_reason = ?', [req.body.reason.trim()]))) return stale(res)
  mail.dealMail(d.fighter_email, d, 'De sponsor keurt je bewijs af', [`Reden: ${req.body.reason.trim()}`, 'Je kunt nieuw bewijs uploaden. Komen jullie er niet uit, dan beslist FightMarketing.'], 'Nieuw bewijs uploaden').catch(() => {})
  mail.adminMail(`Geschil bij deal ${d.id}`, [`${d.company} keurt het bewijs van ${d.fighter_name} af.`, `Reden: ${req.body.reason.trim()}`]).catch(() => {})
  await reply(req, res, d.id)
})

const contractPdf = withDeal(['fighter', 'sponsor', 'admin'], async (req, res, d) => pdf.contract(res, d))
const invoicePdf = withDeal(['sponsor', 'admin'], async (req, res, d) => {
  if (!d.invoice_no) return res.status(404).json({ error: 'Er is nog geen factuur.' })
  const credit = req.query.credit === '1'
  if (credit && !d.refunded_at) return res.status(404).json({ error: 'Er is geen creditfactuur.' })
  pdf.invoice(res, d, credit)
})

// ── Beheer ───────────────────────────────────────────────────────────────────
const adminList = wrap(async (req, res) => {
  const deals = (await D.rows('ORDER BY d.id DESC LIMIT 500')).map(d => view(d, req.user))
  const fighters = await all(`SELECT p.id, p.slug, p.name, p.gym, p.active, u.email FROM sp_fighters p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC`)
  const sponsors = await one('SELECT COUNT(*) AS n FROM sp_companies')
  res.json({ deals, fighters, sponsors: Number(sponsors.n), pay_ready: payReady(), mollie: mollie.isLive(), company_ready: R.companyReady() })
})

const adminPaid = withDeal(['admin'], async (req, res, d) => {
  if (!(await D.move(d.id, 'approved', 'paid_out', `payout_at = datetime('now')`))) return stale(res)
  mail.dealMail(d.fighter_email, d, 'Je geld is onderweg', [`${D.eur(d.amount_cents)} is overgemaakt voor: ${D.label(d)}.`]).catch(() => {})
  await reply(req, res, d.id)
})

const adminDecide = withDeal(['admin'], async (req, res, d) => {
  const ok = req.body.outcome === 'approve' ? await D.approve(d, 'disputed')
    : req.body.outcome === 'refund' ? await D.startRefund(d, ['paid', 'disputed'], 'FightMarketing heeft beslist dat de sponsor zijn geld terugkrijgt.')
    : false
  if (!ok) return stale(res)
  await reply(req, res, d.id)
})

const adminFighter = wrap(async (req, res) => {
  await db.execute({ sql: 'UPDATE sp_fighters SET active = ? WHERE id = ?', args: [req.body.active === true ? 1 : 0, req.params.id] })
  res.json({ ok: true })
})

module.exports = {
  config, listFighters, getFighter, mine, saveFighter, saveCompany, unsubscribe, addFight, removeFight,
  propose, getDeal, accept, decline, cancel, pay, mockPay, webhook, proof, approveDeal, dispute,
  contractPdf, invoicePdf, adminList, adminPaid, adminDecide, adminFighter,
}
