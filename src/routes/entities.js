import express from 'express'
import { body, validationResult } from 'express-validator'
import pool, { isReady } from '../db/pool.js'
import { requireRole } from './_middleware.js'
import { writeLog } from './_logger.js'

const router = express.Router()

function toCsvValue(value) {
	if (value === null || typeof value === 'undefined') return ''
	const str = String(value)
	if (/[",\n\r]/.test(str)) {
		return '"' + str.replace(/"/g, '""') + '"'
	}
	return str
}

// List
router.get('/', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const selectedNomCourt = (req.query.nom_court || '').trim()
		const nomLongContains = (req.query.nom_long || '').trim()
		if (!isReady()) {
			return res.render('entities_list', { title: 'Entités', entities: [], dbDown: true, nomCourtOptions: [], filters: { nom_court: selectedNomCourt, nom_long: nomLongContains } })
		}

		// Options pour la liste déroulante
		const [nomCourtRows] = await pool.query('SELECT DISTINCT nom_court FROM entites ORDER BY nom_court ASC')
		const nomCourtOptions = nomCourtRows.map(r => r.nom_court)

		// Requête de liste avec filtres éventuels
		let sql = 'SELECT * FROM entites'
		const whereParts = []
		const params = []
		if (selectedNomCourt) {
			whereParts.push('nom_court=?')
			params.push(selectedNomCourt)
		}
		if (nomLongContains) {
			whereParts.push('nom_long LIKE ?')
			params.push(`%${nomLongContains}%`)
		}
		if (whereParts.length) {
			sql += ' WHERE ' + whereParts.join(' AND ')
		}
		sql += ' ORDER BY id_entite DESC'

		const [rows] = await pool.query(sql, params)
		res.render('entities_list', { title: 'Entités', entities: rows, nomCourtOptions, filters: { nom_court: selectedNomCourt, nom_long: nomLongContains } })
	} catch (err) {
		next(err)
	}
})

// Export CSV des résultats filtrés
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const selectedNomCourt = (req.query.nom_court || '').trim()
		const nomLongContains = (req.query.nom_long || '').trim()

		let sql = `SELECT id_entite, nom_court, nom_long, description FROM entites`
		const whereParts = []
		const params = []
		if (selectedNomCourt) { whereParts.push('nom_court=?'); params.push(selectedNomCourt) }
		if (nomLongContains) { whereParts.push('nom_long LIKE ?'); params.push(`%${nomLongContains}%`) }
		if (whereParts.length) sql += ' WHERE ' + whereParts.join(' AND ')
		sql += ' ORDER BY id_entite DESC'

		const [rows] = await pool.query(sql, params)
		const headers = ['id_entite','nom_court','nom_long','description']
		const lines = [headers.join(',')]
		for (const r of rows) {
			lines.push([
				toCsvValue(r.id_entite),
				toCsvValue(r.nom_court),
				toCsvValue(r.nom_long),
				toCsvValue(r.description)
			].join(','))
		}

		const fileName = 'export_entites.csv'
		res.setHeader('Content-Type', 'text/csv; charset=utf-8')
		res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
		return res.send(lines.join('\n'))
	} catch (err) { next(err) }
})

// Create form
router.get('/new', requireRole('Administrateur'), (req, res) => {
	if (!isReady()) {
		return res.status(503).render('entities_form', { title: 'Créer une entité', entity: {}, errors: [{ msg: 'Base de données indisponible. Configurez .env et relancez.' }] })
	}
	res.render('entities_form', { title: 'Créer une entité', entity: {}, errors: [] })
})

// Create
router.post(
	'/new',
	requireRole('Administrateur'),
	body('nom_court').trim().isLength({ min: 1, max: 20 }).withMessage('Nom court requis (max 20)'),
	body('nom_long').trim().isLength({ min: 1, max: 128 }).withMessage('Nom long requis (max 128)'),
	body('description').optional({ checkFalsy: true }).trim().isLength({ max: 128 }).withMessage('Max 128'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const entity = { nom_court: req.body.nom_court, nom_long: req.body.nom_long, description: req.body.description || null }
		if (!errors.isEmpty()) {
			return res.status(400).render('entities_form', { title: 'Créer une entité', entity, errors: errors.array() })
		}
		try {
			if (!isReady()) {
				return res.status(503).render('entities_form', { title: 'Créer une entité', entity, errors: [{ msg: 'Base de données indisponible.' }] })
			}
			const nomCourtUpper = String(entity.nom_court || '').trim().toUpperCase()
			const [ins] = await pool.query('INSERT INTO entites (nom_court, nom_long, description) VALUES (?, ?, ?)', [nomCourtUpper, entity.nom_long, entity.description])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/entities')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				return res.status(400).render('entities_form', { title: 'Créer une entité', entity, errors: [{ msg: 'Nom court déjà utilisé.' }] })
			}
			next(err)
		}
	}
)

// Edit form
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
	try {
		if (!isReady()) {
			return res.status(503).render('entities_form', { title: 'Modifier une entité', entity: {}, errors: [{ msg: 'Base de données indisponible.' }] })
		}
		const [rows] = await pool.query('SELECT * FROM entites WHERE id_entite=?', [req.params.id])
		if (!rows[0]) return res.sendStatus(404)
		res.render('entities_form', { title: 'Modifier une entité', entity: rows[0], errors: [] })
	} catch (err) {
		next(err)
	}
})

// Update
router.post(
	'/:id/edit',
	requireRole('Administrateur'),
	body('nom_court').trim().isLength({ min: 1, max: 20 }).withMessage('Nom court requis (max 20)'),
	body('nom_long').trim().isLength({ min: 1, max: 128 }).withMessage('Nom long requis (max 128)'),
	body('description').optional({ checkFalsy: true }).trim().isLength({ max: 128 }).withMessage('Max 128'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const entity = { id_entite: req.params.id, nom_court: req.body.nom_court, nom_long: req.body.nom_long, description: req.body.description || null }
		if (!errors.isEmpty()) {
			return res.status(400).render('entities_form', { title: 'Modifier une entité', entity, errors: errors.array() })
		}
		try {
			if (!isReady()) {
				return res.status(503).render('entities_form', { title: 'Modifier une entité', entity, errors: [{ msg: 'Base de données indisponible.' }] })
			}
			const nomCourtUpper = String(entity.nom_court || '').trim().toUpperCase()
			await pool.query('UPDATE entites SET nom_court=?, nom_long=?, description=? WHERE id_entite=?', [nomCourtUpper, entity.nom_long, entity.description, entity.id_entite])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/entities')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				return res.status(400).render('entities_form', { title: 'Modifier une entité', entity, errors: [{ msg: 'Nom court déjà utilisé.' }] })
			}
			next(err)
		}
	}
)

// Delete
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
	try {
		if (!isReady()) {
			return res.status(503).send('Base de données indisponible')
		}
		await pool.query('DELETE FROM entites WHERE id_entite=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/entities')
	} catch (err) {
		next(err)
	}
})

export default router


