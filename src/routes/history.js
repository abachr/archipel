import express from 'express'
import pool from '../db/pool.js'
import { requireRole } from './_middleware.js'
import { writeLog } from './_logger.js'

const router = express.Router()

router.get('/historique', requireRole('Administrateur'), async (req, res, next) => {
	try {
		// Log de l'accès à l'historique
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		const [users] = await pool.query('SELECT DISTINCT operateur FROM logs WHERE operateur IS NOT NULL AND operateur<>"" ORDER BY operateur ASC')
		res.render('history_form', { title: 'Historique', filters: {}, results: [], users })
	} catch (err) { next(err) }
})

router.get('/historique/search', requireRole('Administrateur'), async (req, res, next) => {
	try {
		// Log de la recherche dans l'historique
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		const { operateur, date_from, date_to } = req.query
		const clauses = []
		const params = []
		if (operateur) { clauses.push('operateur=?'); params.push(operateur) }
		if (date_from) { clauses.push('date>=?'); params.push(date_from) }
		if (date_to) { clauses.push('date<=?'); params.push(date_to) }
		const where = clauses.length ? ('WHERE ' + clauses.join(' AND ')) : ''
		const [rows] = await pool.query(`SELECT url, date, operateur FROM logs ${where} ORDER BY date DESC LIMIT 500`, params)
		const [users] = await pool.query('SELECT DISTINCT operateur FROM logs WHERE operateur IS NOT NULL AND operateur<>"" ORDER BY operateur ASC')
		res.render('history_form', { title: 'Historique', filters: req.query, results: rows, users })
	} catch (err) { next(err) }
})

// Export CSV des résultats filtrés
router.get('/historique/export', requireRole('Administrateur'), async (req, res, next) => {
    try {
        // Log de l'export de l'historique
        await writeLog(req.originalUrl, req.session?.user?.username)
        
        const { operateur, date_from, date_to } = req.query
        const clauses = []
        const params = []
        if (operateur) { clauses.push('operateur=?'); params.push(operateur) }
        if (date_from) { clauses.push('date>=?'); params.push(date_from) }
        if (date_to) { clauses.push('date<=?'); params.push(date_to) }
        const where = clauses.length ? ('WHERE ' + clauses.join(' AND ')) : ''
        const [rows] = await pool.query(`SELECT url, date, operateur FROM logs ${where} ORDER BY date DESC LIMIT 500`, params)

        function toCsvValue(value) {
            if (value === null || typeof value === 'undefined') return ''
            const str = String(value)
            if (/[",\n\r]/.test(str)) {
                return '"' + str.replace(/"/g, '""') + '"'
            }
            return str
        }

        function formatDateFR(value) {
            const d = new Date(value)
            const pad = (n) => String(n).padStart(2, '0')
            const day = pad(d.getDate())
            const month = pad(d.getMonth() + 1)
            const year = d.getFullYear()
            const hours = pad(d.getHours())
            const minutes = pad(d.getMinutes())
            const seconds = pad(d.getSeconds())
            return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`
        }

        const headers = ['date','url','operateur']
        const lines = [headers.join(',')]
        for (const r of rows) {
            lines.push([
                toCsvValue(formatDateFR(r.date)),
                toCsvValue(r.url || ''),
                toCsvValue(r.operateur || '')
            ].join(','))
        }

        const fileName = 'export_historique.csv'
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
        return res.send(lines.join('\n'))
    } catch (err) { next(err) }
})

export default router
