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
        const [depots] = await pool.query('SELECT DISTINCT nom_depot FROM depots ORDER BY nom_depot ASC')
        const nomDepotOptions = depots.map(d => d.nom_depot)

        const whereParts = []
        const params = []
        if (selectedDepot) { whereParts.push('d.nom_depot=?'); params.push(selectedDepot) }
        const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

        const [rows] = await pool.query(`
            SELECT s.id_salle, s.numero_salle, s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette,
                   d.nom_depot
            FROM salles s
            JOIN depots d ON d.id_depot=s.id_depot
            ${whereSql}
            ORDER BY d.nom_depot ASC, s.numero_salle ASC`, params)
        res.render('salles_list', { title: 'Salles', salles: rows, nomDepotOptions, filters: { nom_depot: selectedDepot } })
    } catch (err) { next(err) }
})

// Export CSV des résultats affichés
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const selectedDepot = (req.query.nom_depot || '').trim()
        const whereParts = []
        const params = []
        if (selectedDepot) { whereParts.push('d.nom_depot=?'); params.push(selectedDepot) }
        const whereSql = whereParts.length ? ('WHERE ' + whereParts.join(' AND ')) : ''

        const [rows] = await pool.query(`
            SELECT d.nom_depot, s.numero_salle, s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette
            FROM salles s
            JOIN depots d ON d.id_depot=s.id_depot
            ${whereSql}
            ORDER BY d.nom_depot ASC, s.numero_salle ASC`, params)

        function toCsvValue(value) {
            if (value === null || typeof value === 'undefined') return ''
            const str = String(value)
            if (/[",\n\r]/.test(str)) {
                return '"' + str.replace(/"/g, '""') + '"'
            }
            return str
        }

        const headers = ['nom_depot','numero_salle','nb_rangees','nb_travees','nb_tablettes','capacite_tablette']
        const lines = [headers.map(toCsvValue).join(',')]
        for (const r of rows) {
            lines.push([
                toCsvValue(r.nom_depot),
                toCsvValue(r.numero_salle),
                toCsvValue(r.nb_rangees),
                toCsvValue(r.nb_travees),
                toCsvValue(r.nb_tablettes),
                toCsvValue(r.capacite_tablette)
            ].join(','))
        }

        const label = selectedDepot || 'tous'
        const ascii = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        const safeLabel = ascii
            .replace(/[^A-Za-z0-9_-]+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_+|_+$/g, '')
        const fileName = `export_salles_depot_${safeLabel}.csv`
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
        return res.send(lines.join('\n'))
    } catch (err) { next(err) }
})

// Formulaire de création
router.get('/new', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
        res.render('salles_form', { title: 'Nouvelle salle', salle: {}, depots, errors: [] })
    } catch (err) { next(err) }
})

// Création
router.post(
    '/new',
    requireRole('Administrateur'),
    body('numero_salle').trim().isLength({ min: 1, max: 64 }).withMessage('Numéro de salle requis (max 64)'),
    body('id_depot').isInt({ min: 1 }).withMessage('Dépôt requis'),
    body('nb_rangees').isInt({ min: 1 }).withMessage('Nombre de rangées requis (>=1)'),
    body('nb_travees').isInt({ min: 1 }).withMessage('Nombre de travées requis (>=1)'),
    body('nb_tablettes').isInt({ min: 1 }).withMessage('Nombre de tablettes requis (>=1)'),
    body('capacite_tablette').isInt({ min: 1 }).withMessage('Capacité par tablette requise (>=1)'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const salle = {
            numero_salle: req.body.numero_salle,
            id_depot: Number(req.body.id_depot) || 0,
            nb_rangees: Number(req.body.nb_rangees) || 0,
            nb_travees: Number(req.body.nb_travees) || 0,
            nb_tablettes: Number(req.body.nb_tablettes) || 0,
            capacite_tablette: Number(req.body.capacite_tablette) || 0
        }
        if (!errors.isEmpty()) {
            const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
            return res.status(400).render('salles_form', { title: 'Nouvelle salle', salle, depots, errors: errors.array() })
        }
        try {
            const [result] = await pool.query('INSERT INTO salles (numero_salle, id_depot, nb_rangees, nb_travees, nb_tablettes, capacite_tablette) VALUES (?, ?, ?, ?, ?, ?)', [salle.numero_salle, salle.id_depot, salle.nb_rangees, salle.nb_travees, salle.nb_tablettes, salle.capacite_tablette])
			await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/salles')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
                return res.status(400).render('salles_form', { title: 'Nouvelle salle', salle, depots, errors: [{ msg: 'Numéro de salle déjà utilisé.' }] })
            }
            next(err)
        }
    }
)

// Formulaire d'édition
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const [rows] = await pool.query('SELECT * FROM salles WHERE id_salle=?', [req.params.id])
        if (!rows[0]) return res.sendStatus(404)
        const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
        res.render('salles_form', { title: 'Modifier une salle', salle: rows[0], depots, errors: [] })
    } catch (err) { next(err) }
})

// Mise à jour
router.post(
    '/:id/edit',
    requireRole('Administrateur'),
    body('numero_salle').trim().isLength({ min: 1, max: 64 }).withMessage('Numéro de salle requis (max 64)'),
    body('id_depot').isInt({ min: 1 }).withMessage('Dépôt requis'),
    body('nb_rangees').isInt({ min: 1 }).withMessage('Nombre de rangées requis (>=1)'),
    body('nb_travees').isInt({ min: 1 }).withMessage('Nombre de travées requis (>=1)'),
    body('nb_tablettes').isInt({ min: 1 }).withMessage('Nombre de tablettes requis (>=1)'),
    body('capacite_tablette').isInt({ min: 1 }).withMessage('Capacité par tablette requise (>=1)'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const salle = {
            id_salle: req.params.id,
            numero_salle: req.body.numero_salle,
            id_depot: Number(req.body.id_depot) || 0,
            nb_rangees: Number(req.body.nb_rangees) || 0,
            nb_travees: Number(req.body.nb_travees) || 0,
            nb_tablettes: Number(req.body.nb_tablettes) || 0,
            capacite_tablette: Number(req.body.capacite_tablette) || 0
        }
        if (!errors.isEmpty()) {
            const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
            return res.status(400).render('salles_form', { title: 'Modifier une salle', salle, depots, errors: errors.array() })
        }
        try {
            await pool.query('UPDATE salles SET numero_salle=?, id_depot=?, nb_rangees=?, nb_travees=?, nb_tablettes=?, capacite_tablette=? WHERE id_salle=?', [salle.numero_salle, salle.id_depot, salle.nb_rangees, salle.nb_travees, salle.nb_tablettes, salle.capacite_tablette, salle.id_salle])
			await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/salles')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
                return res.status(400).render('salles_form', { title: 'Modifier une salle', salle, depots, errors: [{ msg: 'Numéro de salle déjà utilisé.' }] })
            }
            next(err)
        }
    }
)

// Suppression (interdite si référencée dans positions)
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
    try {
        // Empêcher la suppression si des positions référencent la salle
        let referenced = 0
        try {
            const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM positions WHERE id_salle=?', [req.params.id])
            referenced = Number(row?.n || 0)
        } catch (_) { referenced = 0 }
        if (referenced > 0) {
            return res.status(400).send('Suppression impossible: salle référencée par des positions.')
        }
        await pool.query('DELETE FROM salles WHERE id_salle=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
        res.redirect('/salles')
    } catch (err) { next(err) }
})

export default router


