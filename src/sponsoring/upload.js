/**
 * Uploads van gewone gebruikers (foto, logo, bewijs). Strenger dan de
 * admin-upload: alleen echte JPG/PNG/WebP, gecontroleerd op inhoud, en de
 * extensie komt nooit van de gebruiker.
 */
const multer = require('multer')
const path   = require('path')
const crypto = require('crypto')
const fs     = require('fs/promises')
const { UPLOADS_DIR } = require('../config')

const sniff = (b) => {
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return '.webp'
  return null
}

const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('image')

module.exports = (req, res, next) => parse(req, res, async (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Foto te groot (max 10 MB).' : 'Upload mislukt.' })
  const ext = req.file && sniff(req.file.buffer)
  if (!ext) return res.status(400).json({ error: 'Gebruik een JPG, PNG of WebP.' })
  try {
    const dir = path.join(UPLOADS_DIR, 'sponsoring')
    await fs.mkdir(dir, { recursive: true })
    const name = crypto.randomBytes(16).toString('hex') + ext
    await fs.writeFile(path.join(dir, name), req.file.buffer)
    res.json({ url: `/uploads/sponsoring/${name}` })
  } catch (e) { next(e) }
})
module.exports.isUpload = (v) => typeof v === 'string' && /^\/uploads\/sponsoring\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(v)
