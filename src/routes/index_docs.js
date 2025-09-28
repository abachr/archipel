import express from 'express'
import { body, validationResult } from 'express-validator'
import pool from '../db/pool.js'
import { writeLog } from './_logger.js'
import { requireRole } from './_middleware.js'

const router = express.Router()

// List by class
router.get('/classes/:id/checklist', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [clsRows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [req.params.id])
		if (!clsRows[0]) return res.sendStatus(404)
		const [docs] = await pool.query('SELECT * FROM documents WHERE id_classe=? ORDER BY intitule_document ASC', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('index_list', { title: 'Index de dossier', classe: clsRows[0], docs })
	} catch (err) { next(err) }
})

// New form
router.get('/classes/:id/checklist/new', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [clsRows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [req.params.id])
		if (!clsRows[0]) return res.sendStatus(404)
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('index_form', { title: 'Nouveau document', classe: clsRows[0], doc: {}, errors: [] })
	} catch (err) { next(err) }
})

// Create
router.post('/classes/:id/checklist/new', requireRole('Administrateur'),
	body('intitule_document').trim().isLength({ min: 1, max: 255 }).withMessage('Intitulé requis'),
	body('est_inclus').optional().isIn(['Oui','Non']).withMessage('Valeur invalide'),
	body('fichier_associe').optional({ checkFalsy: true }).trim().isLength({ max: 512 }).withMessage('Lien trop long'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const doc = {
			intitule_document: req.body.intitule_document,
			est_inclus: req.body.est_inclus === 'Oui' ? 1 : 0,
			fichier_associe: req.body.fichier_associe || null
		}
		const classId = Number(req.params.id)
		try {
			const [clsRows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [classId])
			if (!clsRows[0]) return res.sendStatus(404)
			if (!errors.isEmpty()) {
				return res.status(400).render('index_form', { title: 'Nouveau document', classe: clsRows[0], doc, errors: errors.array() })
			}
			await pool.query('INSERT INTO documents (id_classe, intitule_document, est_inclus, fichier_associe) VALUES (?, ?, ?, ?)', [classId, doc.intitule_document, doc.est_inclus, doc.fichier_associe])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect(`/classes/${classId}/checklist`)
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				const [clsRows2] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [classId])
				return res.status(400).render('index_form', { title: 'Nouveau document', classe: clsRows2[0], doc, errors: [{ msg: 'Intitulé déjà utilisé pour cette classe.' }] })
			}
			next(err)
		}
	}
)

// Edit form
router.get('/classes/:cid/checklist/:docId/edit', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [clsRows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [req.params.cid])
		if (!clsRows[0]) return res.sendStatus(404)
		const [docs] = await pool.query('SELECT * FROM documents WHERE id_document=? AND id_classe=?', [req.params.docId, req.params.cid])
		if (!docs[0]) return res.sendStatus(404)
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('index_form', { title: 'Modifier document', classe: clsRows[0], doc: docs[0], errors: [] })
	} catch (err) { next(err) }
})

// Update
router.post('/classes/:cid/checklist/:docId/edit', requireRole('Administrateur'),
	body('intitule_document').trim().isLength({ min: 1, max: 255 }).withMessage('Intitulé requis'),
	body('est_inclus').optional().isIn(['Oui','Non']).withMessage('Valeur invalide'),
	body('fichier_associe').optional({ checkFalsy: true }).trim().isLength({ max: 512 }).withMessage('Lien trop long'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const doc = {
			id_document: req.params.docId,
			intitule_document: req.body.intitule_document,
			est_inclus: req.body.est_inclus === 'Oui' ? 1 : 0,
			fichier_associe: req.body.fichier_associe || null
		}
		try {
			const [clsRows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_classe=?', [req.params.cid])
			if (!clsRows[0]) return res.sendStatus(404)
			if (!errors.isEmpty()) {
				return res.status(400).render('index_form', { title: 'Modifier document', classe: clsRows[0], doc, errors: errors.array() })
			}
			await pool.query('UPDATE documents SET intitule_document=?, est_inclus=?, fichier_associe=? WHERE id_document=? AND id_classe=?', [doc.intitule_document, doc.est_inclus, doc.fichier_associe, doc.id_document, req.params.cid])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect(`/classes/${req.params.cid}/checklist`)
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				return res.status(400).render('index_form', { title: 'Modifier document', classe: { id_classe: req.params.cid }, doc, errors: [{ msg: 'Intitulé déjà utilisé pour cette classe.' }] })
			}
			next(err)
		}
	}
)

// Delete
router.post('/classes/:cid/checklist/:docId/delete', requireRole('Administrateur'), async (req, res, next) => {
	try {
		await pool.query('DELETE FROM documents WHERE id_document=? AND id_classe=?', [req.params.docId, req.params.cid])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect(`/classes/${req.params.cid}/checklist`)
	} catch (err) { next(err) }
})

export default router
