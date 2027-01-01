/** Doorloopt het sponsorplatform van begin tot eind met een nagebootste Mollie. */
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), os = require('os'), path = require('path')
const { execFileSync } = require('child_process')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-'))
Object.assign(process.env, {
  DATABASE_URL: `file:${dir}/t.db`, UPLOADS_DIR: `${dir}/uploads`, JWT_SECRET: 'test', PORT: '4599', NODE_ENV: 'test',
  MOLLIE_API_KEY: 'test_x', BASE_URL: 'https://example.test', SMTP_HOST: '',
  ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'adminpass1',
  COMPANY_NAME: 'FM', COMPANY_ADDRESS: 'Straat 1', COMPANY_KVK: '12345678', COMPANY_VAT: 'NL1',
})
const B = 'http://localhost:4599/api'
const payments = {}, refunds = []
let refundFails = false
const realFetch = global.fetch
global.fetch = async (url, o = {}) => {
  if (!String(url).startsWith('https://api.mollie.com')) return realFetch(url, o)
  const p = String(url).replace('https://api.mollie.com/v2', '')
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s })
  const body = o.body && JSON.parse(o.body)
  let m
  if (p === '/payments') {
    const id = 'tr_' + (Object.keys(payments).length + 1)
    payments[id] = { id, status: 'open', ...body, _links: { checkout: { href: 'https://pay/' + id } } }
    return json(payments[id], 201)
  }
  if ((m = p.match(/^\/payments\/(\w+)\/refunds$/))) {
    if (o.method !== 'POST') return json({ _embedded: { refunds: refunds.filter(r => r.pid === m[1]) } })
    if (refundFails) return json({ detail: 'te weinig saldo' }, 422)
    refunds.push({ pid: m[1], status: 'queued', value: body.amount.value }); return json({}, 201)
  }
  return json(payments[p.split('/')[2]] || {}, payments[p.split('/')[2]] ? 200 : 404)
}

let db, D, server
const call = async (method, url, token, body) => {
  const form = body instanceof FormData
  const r = await realFetch(B + url, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) })
  const t = Buffer.from(await r.arrayBuffer())
  return { s: r.status, d: r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t }
}
const reg = async (n) => (await call('POST', '/auth/register', null, { email: `${n}@example.test`, password: 'wachtwoord1', first_name: n, last_name: 'Test' })).d.token
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const up = async (t, buf = png, name = 'a.png') => { const f = new FormData(); f.append('image', new Blob([buf], { type: 'image/png' }), name); return call('POST', '/sponsoring/upload', t, f) }
const hook = (id) => realFetch(B + '/sponsoring/webhook', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `id=${id}` })
const status = async (id) => (await D.get(id)).status

let fighter, sponsor, other, admin, slug, logo, fights
const profile = { name: 'Test Vechter', birth_date: '1998-01-01', discipline: 'Boksen', level: 'Prof', iban: 'NL91 ABNA 0417 1643 00', iban_name: 'F Test' }
const fight = (offers) => ({ event_name: 'Gala', event_date: require('../src/sponsoring/rules').addDays(require('../src/sponsoring/rules').today(), 30), offers })

before(async () => {
  execFileSync('node', ['src/migrate.js'], { env: process.env, cwd: path.join(__dirname, '..') })
  require('../src/server')
  db = require('../src/db'); D = require('../src/sponsoring/deals')
  for (let i = 0; i < 50; i++) { try { if ((await realFetch(B + '/health')).ok) break } catch {} await new Promise(r => setTimeout(r, 100)) }
  ;[fighter, sponsor, other] = [await reg('vechter'), await reg('sponsor'), await reg('ander')]
  admin = (await call('POST', '/auth/login', null, { email: 'admin@example.test', password: 'adminpass1' })).d.token
})
after(() => setTimeout(() => process.exit(process.exitCode || 0), 100))

// Nieuwe deal tot en met akkoord; elke deal krijgt een eigen plek
const deal = async (placement) => {
  const f = fights.find(x => x.offers.some(o => o.placement === placement)), o = f.offers.find(x => x.placement === placement)
  const r = await call('POST', '/sponsoring/deals', sponsor, { fight_id: f.id, placement, amount_cents: o.amount_cents, logo_url: logo, agree: true })
  assert.equal(r.s, 201, JSON.stringify(r.d)); return r.d.id
}
const accept = (id) => call('POST', `/sponsoring/deals/${id}/accept`, fighter, { agree: true, allowed: true })
const paid = async (placement) => {
  const id = await deal(placement); await accept(id)
  const u = (await call('POST', `/sponsoring/deals/${id}/pay`, sponsor)).d.url, pid = u.split('/').pop()
  payments[pid].status = 'paid'; await hook(pid); assert.equal(await status(id), 'paid'); return { id, pid }
}

test('profiel: 18+, IBAN en upload worden gecontroleerd', async () => {
  const y = new Date().getFullYear()
  assert.equal((await call('PUT', '/sponsoring/fighter', fighter, { ...profile, birth_date: `${y - 16}-01-01` })).s, 400)
  assert.equal((await call('PUT', '/sponsoring/fighter', fighter, { ...profile, iban: 'NL91ABNA0417164301' })).s, 400)
  const r = await call('PUT', '/sponsoring/fighter', fighter, profile); assert.equal(r.s, 200); slug = r.d.slug
  assert.equal((await call('PUT', '/sponsoring/company', sponsor, { company: '<b>Bedrijf</b>', kvk: '12345678', address: 'Weg 1', postal_code: '1234AB', city: 'Soest', alerts: true })).s, 200)
  assert.equal((await up(sponsor, Buffer.from('<script>alert(1)</script>'), 'x.html')).s, 400)
  const u = await up(sponsor, png, 'x.html'); assert.match(u.d.url, /\.png$/); logo = u.d.url
  const keys = ['shirt_front', 'shirt_back', 'shorts', 'tattoo_back', 'tattoo_arm', 'banner', 'social']
  const f = await call('POST', '/sponsoring/fights', fighter, fight(keys.map(placement => ({ placement, amount_cents: 10000 }))))
  assert.equal(f.s, 201, JSON.stringify(f.d)); fights = f.d.fights
  const pub = JSON.stringify((await call('GET', `/sponsoring/fighters/${slug}`)).d) + JSON.stringify((await call('GET', '/sponsoring/fighters')).d)
  for (const secret of ['1998-01-01', 'NL91', 'example.test']) assert.ok(!pub.includes(secret), secret)
})

test('goede afloop: betalen, bewijs, goedkeuren, uitbetalen', async () => {
  const id = await deal('tattoo_back')
  assert.equal((await call('GET', `/sponsoring/deals/${id}`, other)).s, 404)
  assert.equal((await call('POST', `/sponsoring/deals/${id}/accept`, sponsor, { agree: true, allowed: true })).s, 404)
  assert.equal((await call('POST', `/sponsoring/deals/${id}/accept`, fighter, { agree: true })).s, 400)
  assert.equal((await accept(id)).d.status, 'accepted')
  const a = (await call('POST', `/sponsoring/deals/${id}/pay`, sponsor)).d.url
  assert.equal((await call('POST', `/sponsoring/deals/${id}/pay`, sponsor)).d.url, a, 'zelfde open betaling')
  const pid = a.split('/').pop()
  assert.equal(payments[pid].amount.value, '139.15') // (100 + 15) + 21%
  await hook(pid); assert.equal(await status(id), 'accepted')
  payments[pid].status = 'paid'; await Promise.all([hook(pid), hook(pid), hook(pid)])
  assert.equal(await status(id), 'paid'); assert.equal(refunds.length, 0)
  assert.equal((await call('POST', `/sponsoring/deals/${id}/proof`, fighter, { files: [logo] })).s, 400, 'niet voor het gevecht')
  await db.execute(`UPDATE sp_fights SET event_date = '${require('../src/sponsoring/rules').today()}'`)
  assert.equal((await call('POST', `/sponsoring/deals/${id}/proof`, fighter, { files: [logo], url: 'javascript:alert(1)' })).s, 400)
  assert.equal((await call('POST', `/sponsoring/deals/${id}/proof`, fighter, { files: [logo] })).d.status, 'proof')
  assert.equal((await call('POST', `/sponsoring/deals/${id}/dispute`, sponsor, { reason: 'onscherp' })).d.status, 'disputed')
  assert.equal((await call('POST', `/sponsoring/deals/${id}/proof`, fighter, { files: [logo] })).d.status, 'proof')
  assert.equal((await call('POST', `/sponsoring/deals/${id}/approve`, fighter)).s, 404)
  const ok = await call('POST', `/sponsoring/deals/${id}/approve`, sponsor)
  assert.equal(ok.d.status, 'approved'); assert.ok(!JSON.stringify(ok.d).includes('NL91'))
  assert.equal((await call('POST', `/sponsoring/admin/deals/${id}/paid`, sponsor)).s, 403)
  assert.equal((await call('POST', `/sponsoring/admin/deals/${id}/paid`, admin)).d.status, 'paid_out')
  for (const k of ['contract', 'invoice']) { const r = await call('GET', `/sponsoring/deals/${id}/${k}.pdf`, sponsor); assert.equal(r.d.subarray(0, 4).toString(), '%PDF'); fs.writeFileSync(`${os.tmpdir()}/fm-${k}.pdf`, r.d) }
  assert.equal((await call('GET', `/sponsoring/deals/${id}/invoice.pdf`, fighter)).s, 404)
  await db.execute(`UPDATE sp_fights SET event_date = '${fights[0].event_date}'`)
})

test('geen bewijs: geld automatisch terug, ook na een mislukte poging', async () => {
  const { id, pid } = await paid('shirt_front')
  await D.tick(); assert.equal(await status(id), 'paid')
  await db.execute(`UPDATE sp_fights SET event_date = '2020-01-01'`)
  refundFails = true; await D.tick(); assert.equal(await status(id), 'refund_due')
  refundFails = false; await D.tick(); await D.tick(); assert.equal(await status(id), 'refunded')
  assert.deepEqual(refunds.filter(r => r.pid === pid).map(r => r.value), ['139.15'])
  await db.execute(`UPDATE sp_fights SET event_date = '${fights[0].event_date}'`)
})

test('sponsor reageert niet: automatisch goedgekeurd', async () => {
  const { id } = await paid('shirt_back')
  await db.execute(`UPDATE sp_deals SET status = 'proof', proof_at = datetime('now','-6 days') WHERE id = ${id}`)
  await D.tick(); assert.equal(await status(id), 'proof')
  await db.execute(`UPDATE sp_deals SET proof_at = datetime('now','-8 days') WHERE id = ${id}`)
  await D.tick(); assert.equal(await status(id), 'approved')
})

test('te late betaling gaat terug; gemiste webhook wordt hersteld', async () => {
  const late = await deal('shorts'); await accept(late)
  const p1 = (await call('POST', `/sponsoring/deals/${late}/pay`, sponsor)).d.url.split('/').pop()
  await call('POST', `/sponsoring/deals/${late}/cancel`, sponsor)
  payments[p1].status = 'paid'; await hook(p1); await hook(p1)
  assert.equal(await status(late), 'cancelled'); assert.equal(refunds.filter(r => r.pid === p1).length, 1)
  const missed = await deal('shorts'); await accept(missed)
  const p2 = (await call('POST', `/sponsoring/deals/${missed}/pay`, sponsor)).d.url.split('/').pop()
  payments[p2].status = 'paid'; await D.tick(); assert.equal(await status(missed), 'paid')
  const r = await call('POST', `/sponsoring/deals/${missed}/cancel`, fighter, { reason: 'blessure' })
  assert.equal(r.d.status, 'refunded')
})

test('een plek gaat naar één sponsor', async () => {
  await call('PUT', '/sponsoring/company', other, { company: 'Ander', kvk: '87654321', address: 'Weg 2', postal_code: '1234AB', city: 'Soest' })
  const a = await deal('banner'), f = fights[0]
  const b = (await call('POST', '/sponsoring/deals', other, { fight_id: f.id, placement: 'banner', amount_cents: 10000, logo_url: logo, agree: true })).d.id
  await accept(a); assert.equal(await status(b), 'declined'); assert.equal((await accept(b)).s, 409)
  assert.equal((await call('POST', '/sponsoring/deals', other, { fight_id: f.id, placement: 'banner', amount_cents: 10000, logo_url: logo, agree: true })).s, 400)
})

test('admin-gegevens zijn dicht voor gewone gebruikers', async () => {
  assert.equal((await call('GET', '/sponsoring/admin', sponsor)).s, 403)
  assert.equal((await call('GET', '/sponsoring/admin')).s, 401)
  assert.equal((await call('GET', '/sponsoring/admin', admin)).s, 200)
})
