/** Regels en rekenwerk van het sponsorplatform: alles wat je wilt bijstellen staat hier. */
const { BTW_PCT } = require('../config')

const PLACEMENTS = {
  shirt_front: 'Logo voorkant shirt',
  shirt_back:  'Logo achterkant shirt',
  shorts:      'Logo op short',
  tattoo_back: 'Plaktattoo op de rug',
  tattoo_arm:  'Plaktattoo op de arm',
  banner:      'Banner bij de opkomst',
  social:      'Bedankpost op Instagram',
}

// Servicekosten komen bovenop de prijs van de vechter; de vechter krijgt 100%.
const parsedFee = Number(process.env.SPONSOR_FEE_PCT)
const FEE_PCT = process.env.SPONSOR_FEE_PCT && parsedFee >= 0 && parsedFee <= 100 ? parsedFee : 15

const DAYS = {
  answer: 7,        // vechter moet binnen 7 dagen reageren
  proof: 14,        // bewijs uiterlijk 14 dagen na het gevecht, anders geld terug
  review: 7,        // sponsor heeft 7 dagen om te controleren, daarna automatisch akkoord
}
const MIN_CENTS = 2500
const MAX_CENTS = 2500000

const priceFor = (amount) => {
  const fee = Math.round(amount * FEE_PCT / 100)
  const vat = Math.round((amount + fee) * BTW_PCT)
  return { amount_cents: amount, fee_cents: fee, vat_cents: vat, total_cents: amount + fee + vat }
}

/** Datum van vandaag in Nederland, als YYYY-MM-DD */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date())
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && addDays(v, 0) === v
const isAdult = (birth) => {
  const t = today()
  return `${Number(birth.slice(0, 4)) + 18}${birth.slice(4)}` <= t
}

const cleanIban = (v) => String(v || '').replace(/\s/g, '').toUpperCase()
const isIban = (v) => {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false
  if (v.startsWith('NL') && v.length !== 18) return false
  const digits = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55)
  let rest = 0
  for (const c of digits) rest = (rest * 10 + Number(c)) % 97
  return rest === 1
}

const isHttpUrl = (v) => {
  try { return ['http:', 'https:'].includes(new URL(v).protocol) && v.length <= 500 } catch { return false }
}

/** Gegevens van de verkopende partij; verplicht op contract en factuur. */
const company = () => ({
  name:    (process.env.COMPANY_NAME || '').trim(),
  address: (process.env.COMPANY_ADDRESS || '').trim(),
  kvk:     (process.env.COMPANY_KVK || '').trim(),
  vat:     (process.env.COMPANY_VAT || '').trim(),
})
const companyReady = () => Object.values(company()).every(Boolean)

module.exports = {
  PLACEMENTS, FEE_PCT, DAYS, MIN_CENTS, MAX_CENTS, priceFor, today, addDays,
  isDate, isAdult, cleanIban, isIban, isHttpUrl, company, companyReady,
}
