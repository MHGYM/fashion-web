require('dotenv').config()
const express  = require('express')
const cors     = require('cors')
const helmet   = require('helmet')
const path     = require('path')
const fs       = require('fs')
const upload   = require('./middleware/upload')
const { authenticate, requireAdmin } = require('./middleware/auth')
const { authLimiter } = require('./middleware/rateLimits')
const { ensureSchema } = require('./schema')
const { guardEnv } = require('./guardEnv')
const { APP_URL, UPLOADS_DIR } = require('./config')

// Fail-fast: zonder geheime sleutel zijn login-tokens vervalsbaar
if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET ontbreekt in .env — server start niet.')
  process.exit(1)
}
// Fail-fast: in productie moeten database + uploads op het persistente volume
// staan, anders is alle data na een deploy weg.
guardEnv()

const app = express()
app.set('trust proxy', 1) // juiste client-IP's achter een reverse proxy (nodig voor rate limits)

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // uploads embedbaar vanaf de site
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      // Productfoto's en video's mogen van externe hosts komen (Unsplash, CDN's).
      // blob: is nodig voor de 3D-configurator: een geüploade afbeelding wordt
      // via URL.createObjectURL() in een <img> geladen vóór hij op canvas
      // getekend wordt (img-src, niet media-src — dit is geen <video>/<audio>).
      'img-src':   ["'self'", 'data:', 'https:', 'blob:'],
      'media-src': ["'self'", 'data:', 'https:', 'blob:'],
      // connect-src viel terug op default-src ('self'), wat blob:-fetches
      // blokkeerde — onopgemerkt zolang de 3D-configuratoren de ingebedde
      // GLB-textures toch met een eigen canvas overschreven. Nu de
      // scheenbeschermer-configurator de ECHTE meegeleverde textures
      // (baseColor/normal/ORM) rechtstreeks gebruikt, decodeert Three.js'
      // GLTFLoader die intern via fetch() op een blob:-URL (niet via <img>,
      // dus img-src hierboven dekt dit niet) — zonder connect-src faalt die
      // fetch stil en blijft bv. de normal-map (leerkorrel) onzichtbaar.
      'connect-src': ["'self'", 'blob:'],
      // 'wasm-unsafe-eval': staat WebAssembly.instantiate() toe (nodig voor de
      // meshopt-decoder van de 3D-configurator). Dit is NIET hetzelfde als
      // 'unsafe-eval' — het opent geen JS-eval/inline-scripts, alleen WASM.
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
    },
  },
}))

// CORS: in productie alleen de eigen origins, lokaal alles (Vite-proxy)
const allowedOrigins = [APP_URL, process.env.FRONTEND_URL].filter(Boolean)
app.use(cors({
  origin: process.env.NODE_ENV === 'production' ? allowedOrigins : true,
  credentials: true,
}))

app.use(express.json({ limit: '1mb' })) // afbeeldingen gaan via multipart, geen grote JSON nodig
app.use(express.urlencoded({ extended: false })) // Mollie webhook POST form-encoded
app.use('/uploads', express.static(UPLOADS_DIR))

// Bruteforce-bescherming op login/registratie
app.use('/api/auth/login', authLimiter)
app.use('/api/auth/register', authLimiter)

// Upload endpoint (foto's én video's) — multer-fouten netjes teruggeven
app.post('/api/upload', authenticate, requireAdmin, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Bestand te groot (max 50MB).' : (err.message || 'Upload mislukt.') })
    if (!req.file) return res.status(400).json({ error: 'Geen bestand ontvangen.' })
    res.json({ url: `/uploads/${req.file.filename}` })
  })
})

app.use('/api/auth',      require('./routes/auth'))
app.use('/api/products',  require('./routes/products'))
app.use('/api/cart',      require('./routes/cart'))
app.use('/api/orders',    require('./routes/orders'))
app.use('/api/schools',   require('./routes/schools'))
app.use('/api/users',     require('./routes/users'))
app.use('/api/discounts', require('./routes/discounts'))
app.use('/api/drops',     require('./routes/drops'))
app.use('/api/payments',  require('./routes/payments'))
app.use('/api/customizer', require('./routes/customizer'))
app.use('/api/sponsoring', require('./routes/sponsoring'))
app.use('/api/admin/backup', require('./routes/backup'))

app.get('/api/health', (_, res) => res.json({ ok: true }))

// 404 voor onbekende API-routes (JSON i.p.v. HTML)
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint niet gevonden.' }))

// ── Productie: serveer de client-build als één service ───────────────────────
// Lokaal draait Vite op :5174 (met proxy); op de server staat de build in
// client/dist en handelt Express alles af, incl. SPA-fallback voor React Router.
const clientDist = path.join(__dirname, '../client/dist')
if (fs.existsSync(clientDist)) {
  // Gehashte assets (assets/index-XXXX.js) mogen eeuwig gecachet worden; de
  // rest (vooral index.html) op no-cache zodat de browser na een nieuwe deploy
  // altijd de actuele versie ophaalt — voorkomt "oude versie blijft hangen".
  // Alleen Vite's eigen build-output (dist/assets/index-XXXX.js) draagt een
  // content-hash in de bestandsnaam en mag daarom eeuwig gecachet worden.
  // Alles daarbuiten — index.html, maar ook vervangbare tekeningen in
  // public/-submappen zoals assets/customizer/* en configurator/assets/* —
  // krijgt no-cache, zodat een vervangen bestand meteen zichtbaar is.
  const hashedAssetsDir = path.join(clientDist, 'assets')
  app.use(express.static(clientDist, {
    setHeaders: (res, filePath) => {
      res.setHeader('Cache-Control',
        path.dirname(filePath) === hashedAssetsDir
          ? 'public, max-age=31536000, immutable'
          : 'no-cache')
    }
  }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(clientDist, 'index.html'))
  })
}

// Global error handler — must be last. Lekt in productie geen interne details.
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message)
  if (res.headersSent) return next(err)
  const status = err.status || 500
  const message = status >= 500 && process.env.NODE_ENV === 'production'
    ? 'Interne serverfout.'
    : (err.message || 'Interne serverfout.')
  res.status(status).json({ error: message })
})

const PORT = process.env.PORT || 4000
ensureSchema()
  .then(() => {
    app.listen(PORT, () => console.log(`FightMarketing API draait op poort ${PORT}`))
    // "Drop is open"-mails: check bij start en daarna elke 10 minuten
    const { notifyOpenDrops } = require('./controllers/dropController')
    notifyOpenDrops().catch(() => {})
    setInterval(() => notifyOpenDrops().catch(() => {}), 10 * 60 * 1000)
    // Sponsorplatform: herinneren, verlopen, goedkeuren en terugstorten (elk uur)
    const sponsorTick = () => require('./sponsoring/deals').tick().catch(e => console.error('[SPONSOR]', e.message))
    sponsorTick()
    setInterval(sponsorTick, 60 * 60 * 1000)
    // Dagelijkse database-back-up (consistente snapshot naar het volume)
    require('./backup').scheduleBackups()
  })
  .catch(e => { console.error('Schema fout:', e); process.exit(1) })
