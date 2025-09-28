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
		const selectedEntite = (req.query.entite || '').trim()
		const selectedCode = (req.query.code || '').trim()
		const intituleContains = (req.query.intitule || '').trim()

		// Options pour listes déroulantes
		const [entiteRows] = await pool.query('SELECT DISTINCT nom_court AS entite FROM entites ORDER BY nom_court ASC')
		const entiteOptions = entiteRows.map(r => r.entite)
		const [codeRows] = await pool.query('SELECT DISTINCT code_classe FROM classes_dossiers ORDER BY code_classe ASC')
		const codeOptions = codeRows.map(r => r.code_classe)

		const whereParts = []
		const params = []
		if (selectedEntite) {
			whereParts.push('e.nom_court = ?')
			params.push(selectedEntite)
		}
		if (selectedCode) {
			whereParts.push('c.code_classe = ?')
			params.push(selectedCode)
		}
		if (intituleContains) {
			whereParts.push('c.intitule LIKE ?')
			params.push(`%${intituleContains}%`)
		}
		const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

		const [rows] = await pool.query(`
			SELECT c.id_classe, c.code_classe, c.intitule, c.duree_conservation, c.sort_final, e.nom_court AS entite
			FROM classes_dossiers c
			JOIN entites e ON e.id_entite=c.id_entite
			${whereSql}
			ORDER BY e.nom_court ASC, c.code_classe ASC`, params)
		const errorMessage = req.session.errorMessage
		if (req.session.errorMessage) {
			delete req.session.errorMessage
		}
		res.render('classes_list', { title: 'Classes de dossiers', classes: rows, entiteOptions, codeOptions, filters: { entite: selectedEntite, code: selectedCode, intitule: intituleContains }, errorMessage })
	} catch (err) { next(err) }
})

// Export CSV des résultats affichés
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const selectedEntite = (req.query.entite || '').trim()
		const selectedCode = (req.query.code || '').trim()
		const intituleContains = (req.query.intitule || '').trim()

		const whereParts = []
		const params = []
		if (selectedEntite) { whereParts.push('e.nom_court = ?'); params.push(selectedEntite) }
		if (selectedCode) { whereParts.push('c.code_classe = ?'); params.push(selectedCode) }
		if (intituleContains) { whereParts.push('c.intitule LIKE ?'); params.push(`%${intituleContains}%`) }
		const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

		const [rows] = await pool.query(`
			SELECT e.nom_court AS entite, c.code_classe, c.intitule, c.duree_conservation, c.sort_final
			FROM classes_dossiers c
			JOIN entites e ON e.id_entite=c.id_entite
			${whereSql}
			ORDER BY e.nom_court ASC, c.code_classe ASC`, params)

		const headers = ['Entite','Code','Intitule','Duree_conservation','Sort_final']
		const lines = [headers.join(',')]
		for (const r of rows) {
			lines.push([
				toCsvValue(r.entite),
				toCsvValue(r.code_classe),
				toCsvValue(r.intitule),
				toCsvValue(r.duree_conservation),
				toCsvValue(r.sort_final)
			].join(','))
		}

		const fileName = 'classes_resultats.csv'
		res.setHeader('Content-Type', 'text/csv; charset=utf-8')
		res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
		return res.send(lines.join('\n'))
	} catch (err) { next(err) }
})

// New form
router.get('/new', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		res.render('classes_form', { title: 'Nouvelle classe', cls: {}, entites, errors: [] })
	} catch (err) { next(err) }
})

// Create
router.post(
	'/new',
	requireRole('Administrateur'),
	body('code_classe').trim().isLength({ min: 1, max: 64 }).withMessage('Code requis (max 64)'),
	body('intitule').trim().isLength({ min: 1, max: 255 }).withMessage('Intitulé requis (max 255)'),
	body('id_entite').isInt({ min: 1 }).withMessage('Entité invalide'),
	body('duree_conservation').isInt({ min: 0 }).withMessage('Durée invalide'),
	body('reference_texte_legal').optional({ checkFalsy: true }).trim().isLength({ max: 255 }).withMessage('Référence trop longue'),
	body('sort_final').isIn(['C', 'E']).withMessage('Sort final invalide'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const cls = {
			code_classe: req.body.code_classe,
			intitule: req.body.intitule,
			id_entite: Number(req.body.id_entite) || 0,
			duree_conservation: Number(req.body.duree_conservation) || 0,
			reference_texte_legal: req.body.reference_texte_legal || null,
			sort_final: req.body.sort_final
		}
		if (!errors.isEmpty()) {
			const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
			return res.status(400).render('classes_form', { title: 'Nouvelle classe', cls, entites, errors: errors.array() })
		}
		try {
			const [ins] = await pool.query('INSERT INTO classes_dossiers (code_classe, intitule, id_entite, duree_conservation, reference_texte_legal, sort_final) VALUES (?, ?, ?, ?, ?, ?)', [cls.code_classe, cls.intitule, cls.id_entite, cls.duree_conservation, cls.reference_texte_legal, cls.sort_final])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/classes')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				return res.status(400).render('classes_form', { title: 'Nouvelle classe', cls, entites, errors: [{ msg: 'Code déjà utilisé pour cette entité.' }] })
			}
			next(err)
		}
	}
)

// Edit form
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [rows] = await pool.query('SELECT * FROM classes_dossiers WHERE id_classe=?', [req.params.id])
		if (!rows[0]) return res.sendStatus(404)
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('classes_form', { title: 'Modifier une classe', cls: rows[0], entites, errors: [] })
	} catch (err) { next(err) }
})

// Update
router.post(
	'/:id/edit',
	requireRole('Administrateur'),
	body('code_classe').trim().isLength({ min: 1, max: 64 }).withMessage('Code requis (max 64)'),
	body('intitule').trim().isLength({ min: 1, max: 255 }).withMessage('Intitulé requis (max 255)'),
	body('id_entite').isInt({ min: 1 }).withMessage('Entité invalide'),
	body('duree_conservation').isInt({ min: 0 }).withMessage('Durée invalide'),
	body('reference_texte_legal').optional({ checkFalsy: true }).trim().isLength({ max: 255 }).withMessage('Référence trop longue'),
	body('sort_final').isIn(['C', 'E']).withMessage('Sort final invalide'),
	async (req, res, next) => {
		const errors = validationResult(req)
		const cls = {
			id_classe: req.params.id,
			code_classe: req.body.code_classe,
			intitule: req.body.intitule,
			id_entite: Number(req.body.id_entite) || 0,
			duree_conservation: Number(req.body.duree_conservation) || 0,
			reference_texte_legal: req.body.reference_texte_legal || null,
			sort_final: req.body.sort_final
		}
		if (!errors.isEmpty()) {
			const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
			return res.status(400).render('classes_form', { title: 'Modifier une classe', cls, entites, errors: errors.array() })
		}
		try {
			await pool.query('UPDATE classes_dossiers SET code_classe=?, intitule=?, id_entite=?, duree_conservation=?, reference_texte_legal=?, sort_final=? WHERE id_classe=?', [cls.code_classe, cls.intitule, cls.id_entite, cls.duree_conservation, cls.reference_texte_legal, cls.sort_final, cls.id_classe])
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/classes')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				return res.status(400).render('classes_form', { title: 'Modifier une classe', cls, entites, errors: [{ msg: 'Code déjà utilisé pour cette entité.' }] })
			}
			next(err)
		}
	}
)

// Delete
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
	try {
		// Vérifier s'il y a des pièces qui référencent cette classe
		const [piecesRows] = await pool.query('SELECT COUNT(*) as count FROM pieces WHERE id_classe = ?', [req.params.id])
		const piecesCount = piecesRows[0].count
		
		if (piecesCount > 0) {
			// Récupérer les informations de la classe pour l'erreur
			const [classeRows] = await pool.query(`
				SELECT c.code_classe, c.intitule, e.nom_court AS entite
				FROM classes_dossiers c
				JOIN entites e ON e.id_entite = c.id_entite
				WHERE c.id_classe = ?
			`, [req.params.id])
			
			const classe = classeRows[0]
			const errorMessage = `Impossible de supprimer la classe "${classe.code_classe} - ${classe.intitule}" (${classe.entite}) car elle est référencée par ${piecesCount} pièce(s).`
			
			// Rediriger vers la liste avec le message d'erreur
			req.session.errorMessage = errorMessage
			return res.redirect('/classes')
		}
		
		await pool.query('DELETE FROM classes_dossiers WHERE id_classe=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/classes')
	} catch (err) { next(err) }
})

export default router
