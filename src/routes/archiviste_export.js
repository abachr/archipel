import express from 'express'
import { requireRole } from './_middleware.js'
import pool from '../db/pool.js'
import { promises as fs } from 'fs'
import path from 'path'

const router = express.Router()

// Helpers
function parseIdList(input) {
  return String(input || '')
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

async function ensureDirExists(dirPath) {
  try { await fs.mkdir(dirPath, { recursive: true }) } catch (_) {}
}

function toCsvValue(value) {
  if (value === null || typeof value === 'undefined') return ''
  const str = String(value)
  if (/[",\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"'
  }
  return str
}

async function getAvailablePath(targetPath) {
  const dir = path.dirname(targetPath)
  const ext = path.extname(targetPath)
  const base = path.basename(targetPath, ext)
  let candidate = targetPath
  let idx = 1
  try { await fs.access(candidate) } catch (_) { return candidate }
  while (true) {
    candidate = path.join(dir, `${base}_${idx}${ext}`)
    try { await fs.access(candidate) } catch (_) { return candidate }
    idx += 1
  }
}

async function writeCsv(filePath, headers, rows) {
  const dir = path.dirname(filePath)
  await ensureDirExists(dir)
  const actualPath = await getAvailablePath(filePath)
  const lines = []
  if (headers && headers.length) lines.push(headers.map(toCsvValue).join(','))
  for (const row of rows) {
    lines.push(row.map(toCsvValue).join(','))
  }
  await fs.writeFile(actualPath, lines.join('\n'), 'utf8')
  return actualPath
}

// Export landing page
router.get('/archiviste/export', requireRole('Archiviste'), (req, res) => {
  res.render('archiviste_export_index', { title: 'Export' })
})

// Inventaire UC
router.get('/archiviste/export/inventaire-uc', requireRole('Archiviste'), (req, res) => {
  res.render('archiviste_export_inventaire_uc', { title: "Export - Inventaire du contenu d’unités de conditionnement", count: null, q: {}, exported: false })
})

router.post('/archiviste/export/inventaire-uc/count', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const ucStart = String(req.body.uc_start || '').trim()
    const ucEnd = String(req.body.uc_end || '').trim()
    const ucList = parseIdList(req.body.uc_list)
    // Enforce mutual exclusivity: list wins over interval
    const useList = ucList.length > 0
    const useInterval = !useList && ucStart && ucEnd

    if (!useList && !useInterval) {
      return res.render('archiviste_export_inventaire_uc', { title: "Export - Inventaire du contenu d’unités de conditionnement", count: 0, q: { uc_start: ucStart, uc_end: ucEnd, uc_list: ucList.join(',') }, exported: false })
    }

    let where = ''
    const params = []
    if (useList) {
      where = `WHERE d.numero_uc IN (${ucList.map(()=>'?').join(',')})`
      params.push(...ucList)
    } else {
      // numeric interval (cast); ignore non-numeric numero_uc rows
      where = `WHERE d.numero_uc REGEXP '^[0-9]+$' AND CAST(d.numero_uc AS UNSIGNED) BETWEEN ? AND ?`
      params.push(Number(ucStart), Number(ucEnd))
    }

    const [[row]] = await pool.query(`SELECT COUNT(DISTINCT d.numero_uc) AS n FROM dossiers d ${where}`, params)
    res.render('archiviste_export_inventaire_uc', { title: "Export - Inventaire du contenu d’unités de conditionnement", count: Number(row?.n || 0), q: { uc_start: useInterval ? ucStart : '', uc_end: useInterval ? ucEnd : '', uc_list: useList ? ucList.join(',') : '' }, exported: false })
  } catch (err) {
    return res.render('archiviste_export_inventaire_uc', { title: "Export - Inventaire du contenu d’unités de conditionnement", count: 0, q: { uc_start: '', uc_end: '', uc_list: '' }, exported: false })
  }
})

router.post('/archiviste/export/inventaire-uc/export', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const ucStart = String(req.body.uc_start || '').trim()
    const ucEnd = String(req.body.uc_end || '').trim()
    const ucList = parseIdList(req.body.uc_list)
    const useList = ucList.length > 0
    const useInterval = !useList && ucStart && ucEnd

    if (!useList && !useInterval) {
      return res.redirect('/archiviste/export/inventaire-uc')
    }

    let where = ''
    const params = []
    if (useList) {
      where = `WHERE d.numero_uc IN (${ucList.map(()=>'?').join(',')})`
      params.push(...ucList)
    } else {
      where = `WHERE d.numero_uc REGEXP '^[0-9]+$' AND CAST(d.numero_uc AS UNSIGNED) BETWEEN ? AND ?`
      params.push(Number(ucStart), Number(ucEnd))
    }

    const sql = `
      SELECT d.numero_uc, d.id_dossier, d.objet, e.nom_court AS entite, c.code_classe AS code_classe, doc.intitule_document
      FROM dossiers d
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      LEFT JOIN documents doc ON doc.id_dossier = d.id_dossier
      ${where}
      ORDER BY CAST(d.numero_uc AS UNSIGNED) ASC, d.id_dossier ASC, doc.intitule_document ASC
    `
    const [rows] = await pool.query(sql, params)
    const filePath = 'C:/archipel/exports/inventaire_uc_dos_doc.csv'
    const headers = ['numero_uc','id_dossier','objet','entite','code_classe','intitule_document']
    const data = rows.map(r => [r.numero_uc, r.id_dossier, r.objet, r.entite, r.code_classe, r.intitule_document])
    const actualPath = await writeCsv(filePath, headers, data)
    const fileName = path.basename(actualPath)
    res.render('archiviste_export_inventaire_uc', { title: "Export - Inventaire du contenu d’unités de conditionnement", count: null, q: { uc_start: useInterval ? ucStart : '', uc_end: useInterval ? ucEnd : '', uc_list: useList ? ucList.join(',') : '' }, exported: true, filePath: actualPath, fileName })
  } catch (err) { next(err) }
})

// Documents de dossiers
router.get('/archiviste/export/documents-dossiers', requireRole('Archiviste'), (req, res) => {
  res.render('archiviste_export_documents_dossiers', { title: 'Export - Documents de dossiers', count: null, q: {}, exported: false })
})

router.post('/archiviste/export/documents-dossiers/count', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const idStart = Number(req.body.id_start || 0)
    const idEnd = Number(req.body.id_end || 0)
    const idList = parseIdList(req.body.id_list).map(x => Number(x)).filter(Number.isInteger)
    let where = ''
    const params = []
    if (idList.length) {
      where = `WHERE d.id_dossier IN (${idList.map(()=>'?').join(',')})`
      params.push(...idList)
    } else if (idStart && idEnd && idStart <= idEnd) {
      where = 'WHERE d.id_dossier BETWEEN ? AND ?'
      params.push(idStart, idEnd)
    } else {
      return res.render('archiviste_export_documents_dossiers', { title: 'Export - Documents de dossiers', count: 0, q: { id_start: idStart||'', id_end: idEnd||'', id_list: (req.body.id_list||'') }, exported: false })
    }
    const [[row]] = await pool.query(`SELECT COUNT(DISTINCT d.id_dossier) AS n FROM dossiers d ${where}`, params)
    res.render('archiviste_export_documents_dossiers', { title: 'Export - Documents de dossiers', count: Number(row?.n || 0), q: { id_start: idStart||'', id_end: idEnd||'', id_list: (req.body.id_list||'') }, exported: false })
  } catch (err) { next(err) }
})

router.post('/archiviste/export/documents-dossiers/export', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const idStart = Number(req.body.id_start || 0)
    const idEnd = Number(req.body.id_end || 0)
    const idList = parseIdList(req.body.id_list).map(x => Number(x)).filter(Number.isInteger)
    let where = ''
    const params = []
    if (idList.length) {
      where = `WHERE d.id_dossier IN (${idList.map(()=>'?').join(',')})`
      params.push(...idList)
    } else if (idStart && idEnd && idStart <= idEnd) {
      where = 'WHERE d.id_dossier BETWEEN ? AND ?'
      params.push(idStart, idEnd)
    } else {
      return res.redirect('/archiviste/export/documents-dossiers')
    }
    const sql = `
      SELECT d.id_dossier, d.numero_uc, d.objet, e.nom_court AS nom_entite, c.code_classe, doc.intitule_document
      FROM dossiers d
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      LEFT JOIN documents doc ON doc.id_dossier = d.id_dossier
      ${where}
      ORDER BY d.id_dossier ASC, doc.intitule_document ASC
    `
    const [rows] = await pool.query(sql, params)
    const filePath = 'C:/archipel/exports/documents_dossiers.csv'
    const headers = ['id_dossier','numero_uc','objet','nom_entite','code_classe','intitule_document']
    const data = rows.map(r => [r.id_dossier, r.numero_uc, r.objet, r.nom_entite, r.code_classe, r.intitule_document])
    const actualPath = await writeCsv(filePath, headers, data)
    const fileName = path.basename(actualPath)
    res.render('archiviste_export_documents_dossiers', { title: 'Export - Documents de dossiers', count: null, q: { id_start: idStart||'', id_end: idEnd||'', id_list: (req.body.id_list||'') }, exported: true, filePath: actualPath, fileName })
  } catch (err) { next(err) }
})

// Liste des éliminations en cours
router.get('/archiviste/export/eliminations', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM eliminations')
    res.render('archiviste_export_eliminations', { title: 'Export - Liste des éliminations en cours', count: Number(row?.n || 0), exported: false })
  } catch (err) { next(err) }
})

router.post('/archiviste/export/eliminations/export', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const sql = `
      SELECT d.id_dossier, d.numero_uc, d.objet, e.nom_court AS entite, c.code_classe AS classe,
             DATE_FORMAT(d.date_elimination, '%Y-%m-%d') AS date_elimination, el.a_eliminer
      FROM eliminations el
      JOIN dossiers d ON d.id_dossier=el.id_dossier
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      ORDER BY d.date_elimination ASC, d.id_dossier ASC
    `
    const [rows] = await pool.query(sql)
    const filePath = 'C:/archipel/exports/liste_eliminations_en_cours.csv'
    const headers = ['id_dossier','numero_uc','objet','entite','classe','date_elimination','a_eliminer']
    const data = rows.map(r => [r.id_dossier, r.numero_uc, r.objet, r.entite, r.classe, r.date_elimination, r.a_eliminer])
    const actualPath = await writeCsv(filePath, headers, data)
    const fileName = path.basename(actualPath)
    res.render('archiviste_export_eliminations', { title: 'Export - Liste des éliminations en cours', count: null, exported: true, filePath: actualPath, fileName })
  } catch (err) { next(err) }
})

// Dossiers prélevés
router.get('/archiviste/export/preleves', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM prelevements')
    res.render('archiviste_export_preleves', { title: 'Export - Dossiers prélevés', count: Number(row?.n || 0), exported: false })
  } catch (err) { next(err) }
})

router.post('/archiviste/export/preleves/export', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const sql = `
      SELECT p.id_prelevement, p.id_dossier, p.id_user, DATE_FORMAT(p.date_prelevement, '%Y-%m-%d %H:%i:%s') AS date_prelevement, p.statut
      FROM prelevements p
      ORDER BY p.date_prelevement DESC
    `
    const [rows] = await pool.query(sql)
    const filePath = 'C:/archipel/exports/dossiers_preleves.csv'
    const headers = ['id_prelevement','id_dossier','id_user','date_prelevement','statut']
    const data = rows.map(r => [r.id_prelevement, r.id_dossier, r.id_user, r.date_prelevement, r.statut])
    const actualPath = await writeCsv(filePath, headers, data)
    const fileName = path.basename(actualPath)
    res.render('archiviste_export_preleves', { title: 'Export - Dossiers prélevés', count: null, exported: true, filePath: actualPath, fileName })
  } catch (err) { next(err) }
})

// Réservations annulées
// Export des réservations supprimé - plus de statut "annulee"

export default router


