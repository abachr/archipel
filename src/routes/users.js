import express from 'express'
import { body, validationResult } from 'express-validator'
import bcrypt from 'bcryptjs'
import pool, { isReady } from '../db/pool.js'
import { requireRole } from './_middleware.js'
import { writeLog } from './_logger.js'

const router = express.Router()

// Middleware d'encodage UTF-8 similaire à celui de /pieces
router.use((req, res, next) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (req.body && typeof req.body === 'object') {
        for (const key in req.body) {
            if (typeof req.body[key] === 'string' && req.body[key].includes('\uFFFD')) {
                if (req.originalBody && req.originalBody[key]) {
                    req.body[key] = req.originalBody[key]
                } else {
                    try {
                        const corrected = Buffer.from(req.body[key], 'latin1').toString('utf8')
                        if (!corrected.includes('\uFFFD') && corrected !== req.body[key]) {
                            req.body[key] = corrected
                        } else {
                            req.body[key] = req.body[key].replace(/\uFFFD/g, ' ')
                        }
                    } catch (_) {
                        req.body[key] = req.body[key].replace(/\uFFFD/g, ' ')
                    }
                }
            }
        }
    }
    next()
})

function toCsvValue(value) {
	if (value === null || typeof value === 'undefined') return ''
	const str = String(value)
	if (/[",\n\r]/.test(str)) {
		return '"' + str.replace(/"/g, '""') + '"'
	}
	return str
}

// List users (with filters: username exact, full_name contains)
router.get('/', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const selectedUsername = (req.query.username || '').trim()
		const fullNameContains = (req.query.full_name || '').trim()

		// Options de la liste déroulante des utilisateurs
		const [usernameRows] = await pool.query('SELECT DISTINCT username FROM users ORDER BY username ASC')
		const usernameOptions = usernameRows.map(r => r.username)

		// Construction dynamique du WHERE
		const whereParts = []
		const params = []
		if (selectedUsername) {
			whereParts.push('u.username = ?')
			params.push(selectedUsername)
		}
		if (fullNameContains) {
			whereParts.push('u.full_name LIKE ?')
			params.push(`%${fullNameContains}%`)
		}
		const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

		const [rows] = await pool.query(`
			SELECT u.id, u.username, u.full_name, u.email, u.telephone, u.group_name, u.actif,
			       GROUP_CONCAT(DISTINCT e.nom_court ORDER BY e.nom_court SEPARATOR ', ') AS entites
			FROM users u
			LEFT JOIN user_entites ue ON ue.user_id = u.id
			LEFT JOIN entites e ON e.id_entite = ue.entite_id
			${whereSql}
			GROUP BY u.id
			ORDER BY u.id DESC
		`, params)
		res.render('users_list', { title: 'Utilisateurs', users: rows, usernameOptions, filters: { username: selectedUsername, full_name: fullNameContains } })
	} catch (err) {
		return res.render('users_list', { title: 'Utilisateurs', users: [], dbDown: true, usernameOptions: [], filters: { username: (req.query.username || '').trim(), full_name: (req.query.full_name || '').trim() } })
	}
})

// Export CSV des résultats filtrés
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const selectedUsername = (req.query.username || '').trim()
		const fullNameContains = (req.query.full_name || '').trim()

		const whereParts = []
		const params = []
		if (selectedUsername) { whereParts.push('u.username = ?'); params.push(selectedUsername) }
		if (fullNameContains) { whereParts.push('u.full_name LIKE ?'); params.push(`%${fullNameContains}%`) }
		const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

		const [rows] = await pool.query(`
			SELECT u.id, u.username, u.full_name, u.email, u.telephone, u.group_name, u.actif,
			       GROUP_CONCAT(DISTINCT e.nom_court ORDER BY e.nom_court SEPARATOR ', ') AS entites
			FROM users u
			LEFT JOIN user_entites ue ON ue.user_id = u.id
			LEFT JOIN entites e ON e.id_entite = ue.entite_id
			${whereSql}
			GROUP BY u.id
			ORDER BY u.id DESC
		`, params)

		const headers = ['id','username','full_name','email','telephone','group_name','entites','actif']
		const lines = [headers.join(',')]
		for (const r of rows) {
			lines.push([
				toCsvValue(r.id),
				toCsvValue(r.username),
				toCsvValue(r.full_name),
				toCsvValue(r.email),
				toCsvValue(r.telephone),
				toCsvValue(r.group_name),
				toCsvValue(r.entites),
				toCsvValue(r.actif ? 'Oui' : 'Non')
			].join(','))
		}

		const fileName = 'export_utilisateurs.csv'
		res.setHeader('Content-Type', 'text/csv; charset=utf-8')
		res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
		return res.send(lines.join('\n'))
	} catch (err) { next(err) }
})

// Create form
router.get('/new', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		res.render('users_form', { title: 'Créer un utilisateur', user: { entiteIds: [], groups: [] }, entites, errors: [] })
	} catch (err) {
		next(err)
	}
})

// Create (default password = 'archi')
router.post(
	'/new',
	requireRole('Administrateur'),
	body('username').trim().isLength({ min: 1, max: 64 }).withMessage('Nom utilisateur requis (max 64)'),
	body('full_name').optional({ checkFalsy: true }).trim().isLength({ max: 128 }).withMessage('Nom complet trop long'),
	body('group_name').optional({ checkFalsy: true }).isIn(['Administrateur', 'Archiviste', 'Responsable administratif', 'Correspondant archives']).withMessage('Groupe invalide'),
	body('groups').custom((value, { req }) => {
		const groups = Array.isArray(req.body.groups)
			? req.body.groups
			: (req.body.groups ? [req.body.groups] : (req.body.group_name ? [req.body.group_name] : []))
		return groups.length > 0
	}).withMessage('Au moins un groupe doit être sélectionné'),
	async (req, res, next) => {
		const groupsFromBody = Array.isArray(req.body.groups)
			? req.body.groups
			: (req.body.groups ? [req.body.groups] : (req.body.group_name ? [req.body.group_name] : []))
		const primaryGroup = groupsFromBody[0] || null
		const errors = validationResult(req)
		const user = { username: req.body.username, full_name: req.body.full_name || null, email: req.body.email || null, telephone: req.body.telephone || null, group_name: primaryGroup }
		if (!errors.isEmpty()) {
			return res.status(400).render('users_form', { title: 'Créer un utilisateur', user, errors: errors.array() })
		}
        try {
			if (!isReady()) {
				return res.status(503).render('users_form', { title: 'Créer un utilisateur', user, errors: [{ msg: 'Base de données indisponible.' }] })
			}
			const defaultPassword = 'archi'
			const hash = await bcrypt.hash(defaultPassword, 10)
            const actif = req.body.actif ? 1 : 0
            const voirDoc = req.body.voir_doc ? 1 : 0
            const ajoutDoc = req.body.ajout_doc ? 1 : 0
            const supprDoc = req.body.suppr_doc ? 1 : 0
            const [result] = await pool.query('INSERT INTO users (username, password_hash, full_name, email, telephone, group_name, actif, voir_doc, ajout_doc, suppr_doc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [user.username, hash, user.full_name, user.email, user.telephone, user.group_name, actif, voirDoc, ajoutDoc, supprDoc])
			const userId = result.insertId
			// Save groups (multi)
			const groups = groupsFromBody
			if (groups.length) {
				const groupValues = groups.map(g => [userId, g])
				await pool.query('INSERT IGNORE INTO user_groups (user_id, group_name) VALUES ?', [groupValues])
			}

			// Entities: only if not Admin/Archiviste
			const selectedGroups = (groups.length ? groups : (primaryGroup ? [primaryGroup] : []))
			const canAssignEntities = !selectedGroups.some(g => g === 'Administrateur' || g === 'Archiviste')
			const entiteIds = canAssignEntities ? (Array.isArray(req.body.entiteIds) ? req.body.entiteIds : (req.body.entiteIds ? [req.body.entiteIds] : [])) : []
			if (entiteIds.length) {
				const values = entiteIds.map(id => [userId, Number(id)])
				await pool.query('INSERT IGNORE INTO user_entites (user_id, entite_id) VALUES ?', [values])
			}
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/users')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				return res.status(400).render('users_form', { title: 'Créer un utilisateur', user, errors: [{ msg: 'Nom utilisateur déjà utilisé.' }] })
			}
			next(err)
		}
	}
)

// Edit form
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
	try {
		if (!isReady()) {
			return res.status(503).render('users_form', { title: 'Modifier un utilisateur', user: {}, errors: [{ msg: 'Base de données indisponible.' }] })
		}
		const [rows] = await pool.query('SELECT id, username, full_name, email, telephone, group_name, actif, voir_doc, ajout_doc, suppr_doc FROM users WHERE id=?', [req.params.id])
		if (!rows[0]) return res.sendStatus(404)
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		const [links] = await pool.query('SELECT entite_id FROM user_entites WHERE user_id=?', [req.params.id])
		const entiteIds = links.map(l => String(l.entite_id))
		const [userGroupsRows] = await pool.query('SELECT group_name FROM user_groups WHERE user_id=?', [req.params.id])
		const groups = userGroupsRows.map(g => g.group_name)
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('users_form', { title: 'Modifier un utilisateur', user: { ...rows[0], entiteIds, groups }, entites, errors: [] })
	} catch (err) {
		next(err)
	}
})

// Update
router.post(
	'/:id/edit',
	requireRole('Administrateur'),
	body('username').trim().isLength({ min: 1, max: 64 }).withMessage('Nom utilisateur requis (max 64)'),
	body('full_name').optional({ checkFalsy: true }).trim().isLength({ max: 128 }).withMessage('Nom complet trop long'),
	body('group_name').optional({ checkFalsy: true }).isIn(['Administrateur', 'Archiviste', 'Responsable administratif', 'Correspondant archives']).withMessage('Groupe invalide'),
	body('groups').custom((value, { req }) => {
		const groups = Array.isArray(req.body.groups)
			? req.body.groups
			: (req.body.groups ? [req.body.groups] : (req.body.group_name ? [req.body.group_name] : []))
		return groups.length > 0
	}).withMessage('Au moins un groupe doit être sélectionné'),
	body('password').optional({ checkFalsy: true }).isLength({ min: 6 }).withMessage('Mot de passe min 6 caractères'),
	body('confirm').custom((value, { req }) => {
		if (req.body.password) return value === req.body.password
		return true
	}).withMessage('Confirmation différente'),
	async (req, res, next) => {
		const groupsFromBody = Array.isArray(req.body.groups)
			? req.body.groups
			: (req.body.groups ? [req.body.groups] : (req.body.group_name ? [req.body.group_name] : []))
		const primaryGroup = groupsFromBody[0] || null
		const errors = validationResult(req)
		const user = { id: req.params.id, username: req.body.username, full_name: req.body.full_name || null, email: req.body.email || null, telephone: req.body.telephone || null, group_name: primaryGroup }
		if (!errors.isEmpty()) {
			return res.status(400).render('users_form', { title: 'Modifier un utilisateur', user, errors: errors.array() })
		}
		try {
			if (!isReady()) {
				return res.status(503).render('users_form', { title: 'Modifier un utilisateur', user, errors: [{ msg: 'Base de données indisponible.' }] })
			}
            if (req.body.password) {
				const hash = await bcrypt.hash(req.body.password, 10)
                await pool.query('UPDATE users SET username=?, full_name=?, email=?, telephone=?, group_name=?, actif=?, voir_doc=?, ajout_doc=?, suppr_doc=?, password_hash=? WHERE id=?', [user.username, user.full_name, user.email, user.telephone, user.group_name, (req.body.actif?1:0), (req.body.voir_doc?1:0), (req.body.ajout_doc?1:0), (req.body.suppr_doc?1:0), hash, user.id])
			} else {
                await pool.query('UPDATE users SET username=?, full_name=?, email=?, telephone=?, group_name=?, actif=?, voir_doc=?, ajout_doc=?, suppr_doc=? WHERE id=?', [user.username, user.full_name, user.email, user.telephone, user.group_name, (req.body.actif?1:0), (req.body.voir_doc?1:0), (req.body.ajout_doc?1:0), (req.body.suppr_doc?1:0), user.id])
			}
			// Update groups (multi)
			await pool.query('DELETE FROM user_groups WHERE user_id=?', [user.id])
			const groups = groupsFromBody
			if (groups.length) {
				const groupValues = groups.map(g => [Number(user.id), g])
				await pool.query('INSERT IGNORE INTO user_groups (user_id, group_name) VALUES ?', [groupValues])
			}

			// Update entity associations conditionally
			const canAssignEntities = !groups.some(g => g === 'Administrateur' || g === 'Archiviste')
			await pool.query('DELETE FROM user_entites WHERE user_id=?', [user.id])
			const entiteIds = canAssignEntities ? (Array.isArray(req.body.entiteIds) ? req.body.entiteIds : (req.body.entiteIds ? [req.body.entiteIds] : [])) : []
			if (entiteIds.length) {
				const values = entiteIds.map(id => [Number(user.id), Number(id)])
				await pool.query('INSERT IGNORE INTO user_entites (user_id, entite_id) VALUES ?', [values])
			}
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/users')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				return res.status(400).render('users_form', { title: 'Modifier un utilisateur', user, errors: [{ msg: 'Nom utilisateur déjà utilisé.' }] })
			}
			next(err)
		}
	}
)

// Reset password to 'archi'
router.post('/:id/reset_password', requireRole('Administrateur'), async (req, res, next) => {
	try {
		const hash = await bcrypt.hash('archi', 10)
		await pool.query('UPDATE users SET password_hash=? WHERE id=?', [hash, req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect(`/users/${req.params.id}/edit`)
	} catch (err) { next(err) }
})

// Delete
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
	try {
		if (!isReady()) return res.status(503).send('Base de données indisponible')
		if (req.session.user && String(req.session.user.id) === String(req.params.id)) {
			return res.status(400).send('Impossible de supprimer votre propre compte.')
		}
		await pool.query('DELETE FROM users WHERE id=?', [req.params.id])
		await pool.query('DELETE FROM user_groups WHERE user_id=?', [req.params.id])
		await pool.query('DELETE FROM user_entites WHERE user_id=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/users')
	} catch (err) {
		next(err)
	}
})

export default router


