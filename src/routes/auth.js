import express from 'express'
import bcrypt from 'bcryptjs'
import { body, validationResult } from 'express-validator'
import pool, { isReady } from '../db/pool.js'

const router = express.Router()

router.get('/login', (req, res) => {
	res.render('login', { title: 'Connexion', errors: [], username: '', layout: false })
})

router.post(
	'/login',
	body('username').trim().notEmpty().withMessage('Utilisateur requis'),
	body('password').notEmpty().withMessage('Mot de passe requis'),
	async (req, res, next) => {
		const errors = validationResult(req)
		if (!errors.isEmpty()) {
			return res.status(400).render('login', { title: 'Connexion', errors: errors.array(), username: req.body.username, layout: false })
		}
		if (!isReady()) {
			const offlineUser = process.env.DEFAULT_ADMIN_USERNAME || 'admin'
			const offlinePass = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123'
			if (req.body.username === offlineUser && req.body.password === offlinePass) {
				req.session.user = { username: offlineUser, group: 'Administrateur', fullName: 'Administrateur' }
				return res.redirect('/')
			}
			return res.status(401).render('login', { title: 'Connexion', errors: [{ msg: 'Identifiants invalides' }], username: req.body.username, offline: true, layout: false })
		}
		try {
			const [rows] = await pool.query('SELECT * FROM users WHERE username=? LIMIT 1', [req.body.username])
			let groupName = rows[0]?.group_name
			if (rows[0]) {
				const [grs] = await pool.query('SELECT group_name FROM user_groups WHERE user_id=?', [rows[0].id])
				if (grs.length) {
					groupName = grs.map(g => g.group_name)
				}
			}
			const user = rows[0]
			if (!user) {
				return res.status(401).render('login', { title: 'Connexion', errors: [{ msg: 'Identifiants invalides' }], username: req.body.username, layout: false })
			}
			const ok = await bcrypt.compare(req.body.password, user.password_hash)
			if (!ok) {
				return res.status(401).render('login', { title: 'Connexion', errors: [{ msg: 'Identifiants invalides' }], username: req.body.username, layout: false })
			}
			// Vérifier si l'utilisateur est actif
			if (!user.actif) {
				return res.status(401).render('login', { title: 'Connexion', errors: [{ msg: 'Compte désactivé' }], username: req.body.username, layout: false })
			}
			req.session.user = { id: user.id, username: user.username, group: groupName || user.group_name, fullName: user.full_name }
			// Force change if default password 'archi'
			const isDefault = await bcrypt.compare('archi', user.password_hash)
			if (isDefault) {
				req.session.mustChangePassword = true
				return res.redirect('/change-password')
			}
            // Redirection vers la page profil pour Responsable / Correspondant
            const groups = Array.isArray(req.session.user.group) ? req.session.user.group : [req.session.user.group]
            if (groups.includes('Responsable administratif')) {
                return res.redirect('/responsable/profil')
            }
            if (groups.includes('Correspondant archives')) {
                return res.redirect('/correspondant/profil')
            }
            res.redirect('/')
		} catch (err) {
			next(err)
		}
	}
)

router.get('/change-password', async (req, res) => {
	if (!req.session.user) return res.redirect('/login')
	if (!req.session.mustChangePassword) return res.redirect('/')
	res.render('change_password', { title: 'Changer le mot de passe', errors: [] })
})

router.post('/change-password',
	body('password').isLength({ min: 6 }).withMessage('Mot de passe min 6 caractères'),
	body('confirm').custom((value, { req }) => value === req.body.password).withMessage('Confirmation différente'),
	async (req, res, next) => {
		try {
			if (!req.session.user) return res.redirect('/login')
			if (!req.session.mustChangePassword) return res.redirect('/')
			const errors = validationResult(req)
			if (!errors.isEmpty()) {
				return res.status(400).render('change_password', { title: 'Changer le mot de passe', errors: errors.array() })
			}
			const hash = await bcrypt.hash(req.body.password, 10)
			await pool.query('UPDATE users SET password_hash=? WHERE id=?', [hash, req.session.user.id])
			delete req.session.mustChangePassword
			res.redirect('/')
		} catch (err) { next(err) }
	}
)

router.post('/logout', (req, res) => {
	req.session.destroy(() => {
		res.redirect('/login')
	})
})

export default router


