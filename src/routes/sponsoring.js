const router = require('express').Router()
const { authenticate, requireAdmin } = require('../middleware/auth')
const { sponsorLimiter } = require('../middleware/rateLimits')
const upload = require('../sponsoring/upload')
const c = require('../controllers/sponsorController')

// Openbaar
router.get ('/config',         c.config)
router.get ('/fighters',       c.listFighters)
router.get ('/fighters/:slug', c.getFighter)
router.post('/unsubscribe',    c.unsubscribe)
router.post('/webhook',        c.webhook) // Mollie, geen login

// Ingelogd
router.use(authenticate)
router.get   ('/mine',          c.mine)
router.put   ('/fighter',       sponsorLimiter, c.saveFighter)
router.put   ('/company',       sponsorLimiter, c.saveCompany)
router.post  ('/upload',        sponsorLimiter, upload)
router.post  ('/fights',        sponsorLimiter, c.addFight)
router.delete('/fights/:id',    c.removeFight)
router.post  ('/deals',         sponsorLimiter, c.propose)
router.get   ('/deals/:id',     c.getDeal)
router.get   ('/deals/:id/contract.pdf', c.contractPdf)
router.get   ('/deals/:id/invoice.pdf',  c.invoicePdf)
router.post  ('/deals/:id/accept',   c.accept)
router.post  ('/deals/:id/decline',  c.decline)
router.post  ('/deals/:id/cancel',   c.cancel)
router.post  ('/deals/:id/pay',      sponsorLimiter, c.pay)
router.post  ('/deals/:id/mock-pay', c.mockPay)
router.post  ('/deals/:id/proof',    c.proof)
router.post  ('/deals/:id/approve',  c.approveDeal)
router.post  ('/deals/:id/dispute',  c.dispute)

// Beheer
router.get ('/admin',              requireAdmin, c.adminList)
router.post('/admin/deals/:id/paid',   requireAdmin, c.adminPaid)
router.post('/admin/deals/:id/decide', requireAdmin, c.adminDecide)
router.put ('/admin/fighters/:id', requireAdmin, c.adminFighter)

module.exports = router
