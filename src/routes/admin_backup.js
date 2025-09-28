import express from 'express'
import { requireRole } from './_middleware.js'
import { promises as fs } from 'fs'
import path from 'path'
import { execFile } from 'child_process'

const router = express.Router()

// Sauvegarde
router.get('/admin/sauvegarde', requireRole('Administrateur'), (req, res) => {
  res.render('admin_backup', { title: 'Sauvegarde de la base de données', inProgress: false })
})

router.post('/admin/sauvegarde', requireRole('Administrateur'), async (req, res) => {
  const backupDir = 'C:/archipel/backup'
  const dbName = process.env.DB_NAME || 'archipel'
  const host = process.env.DB_HOST || 'localhost'
  const user = process.env.DB_USER || 'root'
  const password = process.env.DB_PASSWORD || ''
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const fileName = `archipel_${stamp}.sql`
  const filePath = path.join(backupDir, fileName)
  try {
    await fs.mkdir(backupDir, { recursive: true })
    const dumpArgs = ['--host', host, '--user', user, '--single-transaction', '--routines', '--events', '--databases', dbName]
    const stdout = await new Promise((resolve, reject) => {
      const child = execFile('mysqldump', dumpArgs, { env: { ...process.env, MYSQL_PWD: password } }, (err, out, _errOut) => {
        if (err) return reject(err)
        resolve(out)
      })
    })
    await fs.writeFile(filePath, stdout, 'utf8')
    return res.render('admin_backup', { title: 'Sauvegarde de la base de données', inProgress: false, success: true, filePath })
  } catch (e) {
    const msg = e?.message || String(e)
    return res.render('admin_backup', { title: 'Sauvegarde de la base de données', inProgress: false, success: false, error: msg })
  }
})

// Restauration supprimée

export default router


