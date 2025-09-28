import express from 'express'
import pool from '../db/pool.js'
import { requireAnyRole } from './_middleware.js'
import fs from 'fs'
import multer from 'multer'
import path from 'path'
import { fileURLToPath } from 'url'

const router = express.Router()

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, '../public/uploads/documents'))
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
    const ext = path.extname(file.originalname)
    cb(null, 'document-' + uniqueSuffix + ext)
  }
})
const upload = multer({ 
	storage,
	limits: {
		fileSize: 50 * 1024 * 1024 // 50MB max
	}
})

// GET /api/entites - selon droits utilisateur
router.get('/entites', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif','Administrateur'), async (req, res, next) => {
  try {
    const user = req.session.user || {}
    const group = user.group
    const isArchiviste = Array.isArray(group) ? group.includes('Archiviste') : group === 'Archiviste'
    if (isArchiviste) {
      const [rows] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
      return res.json(rows)
    }
    if (!user.id) return res.json([])
    const [rows] = await pool.query(
      `SELECT e.id_entite, e.nom_court
       FROM entites e
       JOIN user_entites ue ON ue.entite_id=e.id_entite
       WHERE ue.user_id=?
       ORDER BY e.nom_court ASC`,
      [user.id]
    )
    return res.json(rows)
  } catch (err) { next(err) }
})

// GET /api/classes?id_entite=...
router.get('/classes', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif','Administrateur'), async (req, res, next) => {
  try {
    const entiteId = req.query.id_entite ? String(req.query.id_entite) : ''
    if (!entiteId) return res.json([])
    const [rows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [entiteId])
    return res.json(rows)
  } catch (err) { next(err) }
})

// GET /api/dossiers - recherche JSON
router.get('/dossiers', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif','Administrateur'), async (req, res, next) => {
  try {
    const user = req.session.user || {}
    const group = user.group
    const isArchiviste = Array.isArray(group) ? group.includes('Archiviste') : group === 'Archiviste'

    const q = {
      id_entite: req.query.id_entite ? String(req.query.id_entite) : '',
      id_classe: req.query.id_classe ? String(req.query.id_classe) : '',
      annee_debut: req.query.annee_debut ? Number(req.query.annee_debut) : '',
      annee_fin: req.query.annee_fin ? Number(req.query.annee_fin) : '',
      id_dossier: req.query.id_dossier ? Number(req.query.id_dossier) : '',
      numero_uc: req.query.numero_uc ? String(req.query.numero_uc).trim() : '',
      objet_q: req.query.objet_q ? String(req.query.objet_q).trim() : ''
    }

    const where = []
    const params = []
    if (q.id_entite) { where.push('d.id_entite=?'); params.push(q.id_entite) }
    if (q.id_classe) { where.push('d.id_classe=?'); params.push(q.id_classe) }
    if (q.id_dossier) { where.push('d.id_dossier=?'); params.push(q.id_dossier) }
    if (q.numero_uc) { where.push('d.numero_uc=?'); params.push(q.numero_uc) }
    if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
    if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(q.annee_debut) }
    if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(q.annee_fin) }

    let entiteFilter = ''
    const entiteParams = []
    if (!isArchiviste && user.id) {
      entiteFilter = ' AND d.id_entite IN (SELECT entite_id FROM user_entites WHERE user_id = ?)' 
      entiteParams.push(user.id)
    }

    const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : ''
    const finalWhere = whereSql + entiteFilter

    const [rows] = await pool.query(`
      SELECT d.id_dossier, d.numero_uc, d.objet, d.annee_debut, d.annee_fin,
             e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule
      FROM dossiers d
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      ${finalWhere}
      ORDER BY d.id_dossier DESC
      LIMIT 200`, [...params, ...entiteParams])
    return res.json(rows)
  } catch (err) { next(err) }
})

export default router

// Dossier détail (sommaire)
router.get('/dossiers/:id', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif','Administrateur'), async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!id) return res.status(400).json({ error: 'id invalide' })
    const [rows] = await pool.query(`
      SELECT d.id_dossier, d.numero_uc, d.objet, d.annee_debut, d.annee_fin,
             d.date_creation, d.date_communicabilite, d.date_elimination,
             d.statut, d.exemplaire, d.operateur_crea,
             e.id_entite, e.nom_court AS entite,
             c.id_classe, c.code_classe, c.intitule AS classe_intitule
      FROM dossiers d
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      WHERE d.id_dossier=?
      LIMIT 1`, [id])
    if (!rows[0]) return res.status(404).json({ error: 'Introuvable' })
    return res.json(rows[0])
  } catch (err) { next(err) }
})

// Documents par dossier
router.get('/dossiers/:id/documents', requireAnyRole('Correspondant archives','Archiviste','Administrateur'), async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!id) return res.json([])
    const [rows] = await pool.query(
      'SELECT id_document, intitule_document, fichier_associe FROM documents WHERE id_dossier=? ORDER BY id_document DESC',
      [id]
    )
    return res.json(rows)
  } catch (err) { next(err) }
})

router.post('/dossiers/:id/documents', requireAnyRole('Correspondant archives','Archiviste','Administrateur'), upload.single('fichier'), async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const intitule = String(req.body.intitule_document || '').trim()
    const fichier = req.file ? req.file.filename : null
    if (!id || !intitule) return res.status(400).json({ error: 'Champs manquants' })
    await pool.query('INSERT INTO documents (id_dossier, intitule_document, fichier_associe) VALUES (?, ?, ?)', [id, intitule, fichier])
    return res.json({ ok: true })
  } catch (err) { next(err) }
})

router.delete('/dossiers/:id/documents/:docId', requireAnyRole('Correspondant archives','Archiviste','Administrateur'), async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const docId = Number(req.params.docId)
    if (!id || !docId) return res.status(400).json({ error: 'Paramètres invalides' })
    const [[row]] = await pool.query('SELECT fichier_associe FROM documents WHERE id_document=? AND id_dossier=?', [docId, id])
    await pool.query('DELETE FROM documents WHERE id_document=? AND id_dossier=?', [docId, id])
    if (row && row.fichier_associe) {
      try {
        const filePath = path.join(__dirname, '../public/uploads/documents', row.fichier_associe)
        await fs.promises.unlink(filePath)
      } catch (_) {}
    }
    return res.json({ ok: true })
  } catch (err) { next(err) }
})


