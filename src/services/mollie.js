/**
 * Mollie betaalservice (API v2).
 * Zonder MOLLIE_API_KEY in .env draait alles in MOCK-modus:
 * betalingen worden gesimuleerd via een interne betaalpagina, zodat de
 * volledige flow lokaal testbaar is. Met een echte (test_)sleutel gaat
 * alles via Mollie, incl. iDEAL.
 */
const MOLLIE_API = 'https://api.mollie.com/v2'

const apiKey   = () => (process.env.MOLLIE_API_KEY || '').trim()
const isLive   = () => !!apiKey()

async function mollieFetch(path, options = {}) {
  const r = await fetch(`${MOLLIE_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const err = new Error(data.detail || data.title || `Mollie fout (${r.status})`)
    err.status = 502
    throw err
  }
  return data
}

/**
 * Maakt een betaling aan. Retourneert { id, checkoutUrl, mock }.
 */
async function createPayment({ amount, description, redirectUrl, orderId }) {
  if (!isLive()) {
    const id = 'mock_' + orderId + '_' + Math.random().toString(36).slice(2, 8)
    return { id, checkoutUrl: `/betalen/mock/${id}?order=${orderId}`, mock: true }
  }

  const body = {
    amount:      { currency: 'EUR', value: Number(amount).toFixed(2) },
    description,
    redirectUrl,
    metadata:    { order_id: orderId },
  }
  // Webhook alleen meesturen als BASE_URL publiek bereikbaar is (Mollie weigert localhost)
  const { BASE_URL } = require('../config')
  if (BASE_URL && !/localhost|127\.0\.0\.1/.test(BASE_URL)) {
    body.webhookUrl = `${BASE_URL}/api/payments/webhook`
  }

  const p = await mollieFetch('/payments', { method: 'POST', body: JSON.stringify(body) })
  return { id: p.id, checkoutUrl: p._links.checkout.href, mock: false }
}

/** Haalt de actuele betaalstatus op bij Mollie. Retourneert null in mock-modus. */
async function getPayment(paymentId) {
  if (!isLive() || paymentId.startsWith('mock_')) return null
  return mollieFetch(`/payments/${paymentId}`)
}

/** Betaling voor een sponsordeal. Alleen met een echte of test-sleutel. */
async function createDealPayment({ cents, description, redirectUrl, dealId }) {
  const body = {
    amount:   { currency: 'EUR', value: (cents / 100).toFixed(2) },
    description, redirectUrl,
    metadata: { deal_id: dealId },
  }
  const { BASE_URL } = require('../config')
  if (BASE_URL && !/localhost|127\.0\.0\.1/.test(BASE_URL)) {
    body.webhookUrl = `${BASE_URL}/api/sponsoring/webhook`
  }
  return mollieFetch('/payments', { method: 'POST', body: JSON.stringify(body) })
}

/** Stort een betaling volledig terug. `key` voorkomt dubbel terugstorten bij een retry. */
async function refundPayment({ paymentId, cents, description, key }) {
  if (paymentId.startsWith('mock_')) return { mock: true }
  // Mollie onthoudt een idempotency-key maar kort; kijk daarom eerst of het al gebeurd is
  const existing = await mollieFetch(`/payments/${paymentId}/refunds`)
  const done = (existing._embedded?.refunds || []).find(r => !['failed', 'canceled'].includes(r.status))
  if (done) return done
  return mollieFetch(`/payments/${paymentId}/refunds`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ amount: { currency: 'EUR', value: (cents / 100).toFixed(2) }, description }),
  })
}

module.exports = { createPayment, getPayment, isLive, createDealPayment, refundPayment }
