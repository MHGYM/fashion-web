/** Mails van het sponsorplatform. Alle gebruikersinvoer wordt ge-escaped. */
const db = require('../db')
const email = require('../services/email')
const { APP_URL } = require('../config')

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function send(to, subject, text, link, button, footer = '') {
  const paragraphs = [].concat(text).map(t => `<p style="font-size:14px;line-height:1.6">${esc(t)}</p>`).join('')
  return email.send({
    to, subject: subject.replace(/[\r\n]+/g, ' '),
    html: email.layout(esc(subject), `${paragraphs}
      <p style="margin:18px 0"><a href="${esc(APP_URL + link)}" style="display:inline-block;background:#0a0a0a;color:#fff;padding:11px 24px;text-decoration:none;font-weight:bold">${esc(button)}</a></p>${footer}`),
  })
}

const dealMail = (to, deal, subject, text, button = 'Open de deal') =>
  send(to, subject, text, `/sponsoring/deal/${deal.id}`, button)

async function adminMail(subject, text) {
  const r = await db.execute(`SELECT email FROM users WHERE role = 'admin'`)
  for (const u of r.rows) await send(u.email, subject, text, '/admin', 'Naar beheer')
}

module.exports = { send, dealMail, adminMail, esc }
