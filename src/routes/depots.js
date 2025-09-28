import express from 'express'
import { body, validationResult } from 'express-validator'
import pool from '../db/pool.js'
import { requireRole } from './_middleware.js'
import { writeLog } from './_logger.js'

const router = express.Router()

// Liste
router.get('/', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const selectedDepot = (req.query.nom_depot || '').trim()
        const descContains = (req.query.description || '').trim()
        const [optionsRows] = await pool.query('SELECT DISTINCT nom_depot FROM depots ORDER BY nom_depot ASC')
        const nomDepotOptions = optionsRows.map(r => r.nom_depot)
        let sql = 'SELECT id_depot, nom_depot, description FROM depots'
        const whereParts = []
        const params = []
        if (selectedDepot) { whereParts.push('nom_depot=?'); params.push(selectedDepot) }
        if (descContains) { whereParts.push('description LIKE ?'); params.push(`%${descContains}%`) }
        if (whereParts.length) sql += ' WHERE ' + whereParts.join(' AND ')
        sql += ' ORDER BY nom_depot ASC'
        const [rows] = await pool.query(sql, params)
        res.render('depots_list', { title: 'Dépôts', depots: rows, nomDepotOptions, filters: { nom_depot: selectedDepot, description: descContains } })
    } catch (err) { next(err) }
})

// Export CSV des résultats
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const selectedDepot = (req.query.nom_depot || '').trim()
        const descContains = (req.query.description || '').trim()
        let sql = 'SELECT id_depot, nom_depot, description FROM depots'
        const whereParts = []
        const params = []
        if (selectedDepot) { whereParts.push('nom_depot=?'); params.push(selectedDepot) }
        if (descContains) { whereParts.push('description LIKE ?'); params.push(`%${descContains}%`) }
        if (whereParts.length) sql += ' WHERE ' + whereParts.join(' AND ')
        sql += ' ORDER BY nom_depot ASC'
        const [rows] = await pool.query(sql, params)

        function toCsvValue(value) {
            if (value === null || typeof value === 'undefined') return ''
            const str = String(value)
            if (/[",\n\r]/.test(str)) {
                return '"' + str.replace(/"/g, '""') + '"'
            }
            return str
        }

        const headers = ['id_depot','nom_depot','description']
        const lines = [headers.join(',')]
        for (const r of rows) {
            lines.push([
                toCsvValue(r.id_depot),
                toCsvValue(r.nom_depot),
                toCsvValue(r.description)
            ].join(','))
        }

        const fileName = 'export_depots.csv'
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
        return res.send(lines.join('\n'))
    } catch (err) { next(err) }
})

// Formulaire de création
router.get('/new', requireRole('Administrateur'), (req, res) => {
    res.render('depots_form', { title: 'Nouveau dépôt', depot: {}, errors: [] })
})

// Création
router.post(
    '/new',
    requireRole('Administrateur'),
    body('nom_depot').trim().isLength({ min: 1, max: 128 }).withMessage('Nom du dépôt requis (max 128)'),
    body('description').optional({ checkFalsy: true }).trim().isLength({ max: 255 }).withMessage('Description trop longue'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const depot = { nom_depot: req.body.nom_depot, description: req.body.description || null }
        if (!errors.isEmpty()) {
            return res.status(400).render('depots_form', { title: 'Nouveau dépôt', depot, errors: errors.array() })
        }
        try {
            const [result] = await pool.query('INSERT INTO depots (nom_depot, description) VALUES (?, ?)', [depot.nom_depot, depot.description])
			await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/depots')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                return res.status(400).render('depots_form', { title: 'Nouveau dépôt', depot, errors: [{ msg: 'Nom de dépôt déjà utilisé.' }] })
            }
            next(err)
        }
    }
)

// Formulaire d'édition
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const [rows] = await pool.query('SELECT id_depot, nom_depot, description FROM depots WHERE id_depot=?', [req.params.id])
        if (!rows[0]) return res.sendStatus(404)
        res.render('depots_form', { title: 'Modifier un dépôt', depot: rows[0], errors: [] })
    } catch (err) { next(err) }
})

// Mise à jour
router.post(
    '/:id/edit',
    requireRole('Administrateur'),
    body('nom_depot').trim().isLength({ min: 1, max: 128 }).withMessage('Nom du dépôt requis (max 128)'),
    body('description').optional({ checkFalsy: true }).trim().isLength({ max: 255 }).withMessage('Description trop longue'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const depot = { id_depot: req.params.id, nom_depot: req.body.nom_depot, description: req.body.description || null }
        if (!errors.isEmpty()) {
            return res.status(400).render('depots_form', { title: 'Modifier un dépôt', depot, errors: errors.array() })
        }
        try {
            await pool.query('UPDATE depots SET nom_depot=?, description=? WHERE id_depot=?', [depot.nom_depot, depot.description, depot.id_depot])
			await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/depots')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                return res.status(400).render('depots_form', { title: 'Modifier un dépôt', depot, errors: [{ msg: 'Nom de dépôt déjà utilisé.' }] })
            }
            next(err)
        }
    }
)

// Suppression (interdite si référencé dans salles)
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
    try {
        // Empêcher la suppression si des salles référencent le dépôt
        let referenced = 0
        try {
            const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM salles WHERE id_depot=?', [req.params.id])
            referenced = Number(row?.n || 0)
        } catch (_) {
            // Si la table salles n'existe pas (environnements anciens), autoriser la suppression
            referenced = 0
        }
        if (referenced > 0) {
            return res.status(400).send('Suppression impossible: dépôt référencé par des salles.')
        }
        await pool.query('DELETE FROM depots WHERE id_depot=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
        res.redirect('/depots')
    } catch (err) { next(err) }
})

export default router


