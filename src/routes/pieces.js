import express from 'express'
import { body, validationResult } from 'express-validator'
import pool from '../db/pool.js'
import { requireRole } from './_middleware.js'
import { writeLog } from './_logger.js'

const router = express.Router()

// Middleware pour gérer l'encodage UTF-8 des requêtes
router.use((req, res, next) => {
	// Définir l'encodage UTF-8 pour les réponses
	res.setHeader('Content-Type', 'text/html; charset=utf-8')
	
	// Corriger l'encodage des données reçues si nécessaire
	if (req.body && typeof req.body === 'object') {
		for (const key in req.body) {
			if (typeof req.body[key] === 'string' && req.body[key].includes('\uFFFD')) {
				// Si les caractères sont corrompus, essayer de les corriger
				// Méthode 1: Utiliser les données originales sauvegardées
				if (req.originalBody && req.originalBody[key]) {
					req.body[key] = req.originalBody[key]
				} else {
					try {
						// Méthode 2: Essayer de décoder depuis latin1 vers utf8
						const corrected = Buffer.from(req.body[key], 'latin1').toString('utf8')
						if (!corrected.includes('\uFFFD') && corrected !== req.body[key]) {
							req.body[key] = corrected
						} else {
							// Méthode 3: Nettoyer les caractères corrompus
							req.body[key] = req.body[key].replace(/\uFFFD/g, ' ')
						}
					} catch (e) {
						// En dernier recours, nettoyer les caractères corrompus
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

// Liste avec filtres
router.get('/', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const idClasse = Number(req.query.id_classe || 0)

        const [classeRows] = await pool.query(`
            SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
            FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
            ORDER BY e.nom_court ASC, c.code_classe ASC`)

        const filters = []
        const params = []
        if (idClasse) { filters.push('p.id_classe=?'); params.push(idClasse) }
        const whereSql = filters.length ? ('WHERE ' + filters.join(' AND ')) : ''

        const [rows] = await pool.query(`
            SELECT p.id_piece, p.titre,
                   c.id_classe, c.code_classe, c.intitule AS classe_intitule,
                   e.nom_court AS entite
            FROM pieces p
            JOIN classes_dossiers c ON c.id_classe=p.id_classe
            JOIN entites e ON e.id_entite=c.id_entite
            ${whereSql}
            ORDER BY e.nom_court ASC, c.code_classe ASC, p.titre ASC
        `, params)

        res.render('pieces_list', {
            title: 'Pièces de dossiers',
            pieces: rows,
            classes: classeRows,
            filters: { id_classe: idClasse || '' }
        })
    } catch (err) { next(err) }
})

// Export des résultats
router.get('/export', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const idClasse = Number(req.query.id_classe || 0)

        const filters = []
        const params = []
        if (idClasse) { filters.push('p.id_classe=?'); params.push(idClasse) }
        const whereSql = filters.length ? ('WHERE ' + filters.join(' AND ')) : ''

        const [rows] = await pool.query(`
            SELECT e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule,
                   p.id_piece, p.titre
            FROM pieces p
            JOIN classes_dossiers c ON c.id_classe=p.id_classe
            JOIN entites e ON e.id_entite=c.id_entite
            ${whereSql}
            ORDER BY e.nom_court ASC, c.code_classe ASC, p.titre ASC
        `, params)

        const headers = ['entite','code_classe','classe_intitule','id_piece','titre']
        const lines = [headers.join(',')]
        for (const r of rows) {
            lines.push([
                toCsvValue(r.entite),
                toCsvValue(r.code_classe),
                toCsvValue(r.classe_intitule),
                toCsvValue(r.id_piece),
                toCsvValue(r.titre),
            ].join(','))
        }

        const fileName = 'pieces_resultats.csv'
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
        return res.send(lines.join('\n'))
    } catch (err) { next(err) }
})

// Formulaire création
router.get('/new', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const [classes] = await pool.query(`
            SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
            FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
            ORDER BY e.nom_court ASC, c.code_classe ASC`)
        res.render('pieces_form', { title: 'Nouvelle pièce', piece: {}, classes, errors: [] })
    } catch (err) { next(err) }
})

// Création
router.post('/new', requireRole('Administrateur'),
    body('titre').trim().isLength({ min: 1, max: 255 }).withMessage('Titre requis (max 255)'),
    body('id_classe').isInt({ min: 1 }).withMessage('Classe invalide'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const piece = {
            titre: req.body.titre,
            id_classe: Number(req.body.id_classe) || 0,
        }
        
        if (!errors.isEmpty()) {
            const [classes] = await pool.query(`
                SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
                FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
                ORDER BY e.nom_court ASC, c.code_classe ASC`)
            return res.status(400).render('pieces_form', { title: 'Nouvelle pièce', piece, classes, errors: errors.array() })
        }
        try {
            const [result] = await pool.query('INSERT INTO pieces (titre, id_classe) VALUES (?, ?)', [piece.titre, piece.id_classe])
		await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/pieces')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                const [classes] = await pool.query(`
                    SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
                    FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
                    ORDER BY e.nom_court ASC, c.code_classe ASC`)
                return res.status(400).render('pieces_form', { title: 'Nouvelle pièce', piece, classes, errors: [{ msg: 'Titre déjà utilisé pour cette classe.' }] })
            }
            next(err)
        }
    }
)

// Formulaire édition
router.get('/:id/edit', requireRole('Administrateur'), async (req, res, next) => {
    try {
        const [rows] = await pool.query('SELECT * FROM pieces WHERE id_piece=?', [req.params.id])
        if (!rows[0]) return res.sendStatus(404)
        const [classes] = await pool.query(`
            SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
            FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
            ORDER BY e.nom_court ASC, c.code_classe ASC`)
        res.render('pieces_form', { title: 'Modifier une pièce', piece: rows[0], classes, errors: [] })
    } catch (err) { next(err) }
})

// Mise à jour
router.post('/:id/edit', requireRole('Administrateur'),
    body('titre').trim().isLength({ min: 1, max: 255 }).withMessage('Titre requis (max 255)'),
    body('id_classe').isInt({ min: 1 }).withMessage('Classe invalide'),
    async (req, res, next) => {
        const errors = validationResult(req)
        const piece = {
            id_piece: Number(req.params.id),
            titre: req.body.titre,
            id_classe: Number(req.body.id_classe) || 0,
        }
        
        if (!errors.isEmpty()) {
            const [classes] = await pool.query(`
                SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
                FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
                ORDER BY e.nom_court ASC, c.code_classe ASC`)
            return res.status(400).render('pieces_form', { title: 'Modifier une pièce', piece, classes, errors: errors.array() })
        }
        try {
            await pool.query('UPDATE pieces SET titre=?, id_classe=? WHERE id_piece=?', [piece.titre, piece.id_classe, piece.id_piece])
            await writeLog(req.originalUrl, req.session?.user?.username)
            res.redirect('/pieces')
        } catch (err) {
            if (err && err.code === 'ER_DUP_ENTRY') {
                const [classes] = await pool.query(`
                    SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
                    FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
                    ORDER BY e.nom_court ASC, c.code_classe ASC`)
                return res.status(400).render('pieces_form', { title: 'Modifier une pièce', piece, classes, errors: [{ msg: 'Titre déjà utilisé pour cette classe.' }] })
            }
            next(err)
        }
    }
)

// Suppression
router.post('/:id/delete', requireRole('Administrateur'), async (req, res, next) => {
    try {
        // Vérifier si la pièce est utilisée dans des dossiers
        const [dossiersPieces] = await pool.query(`
            SELECT COUNT(*) as count 
            FROM dossiers_pieces 
            WHERE id_piece = ?
        `, [req.params.id])
        
        if (dossiersPieces[0].count > 0) {
            // Récupérer les informations de la pièce pour l'erreur
            const [pieceRows] = await pool.query(`
                SELECT p.titre, c.code_classe, e.nom_court AS entite
                FROM pieces p
                JOIN classes_dossiers c ON c.id_classe = p.id_classe
                JOIN entites e ON e.id_entite = c.id_entite
                WHERE p.id_piece = ?
            `, [req.params.id])
            
            const piece = pieceRows[0]
            const errorMessage = `Impossible de supprimer la pièce "${piece.titre}" (${piece.entite} - ${piece.code_classe}). Cette pièce est utilisée dans ${dossiersPieces[0].count} dossier(s) et ne peut pas être supprimée.`
            
            // Récupérer la liste des pièces pour réafficher la page avec l'erreur
            const idClasse = Number(req.query.id_classe || 0)
            const filters = []
            const params = []
            if (idClasse) { filters.push('p.id_classe=?'); params.push(idClasse) }
            const whereSql = filters.length ? ('WHERE ' + filters.join(' AND ')) : ''

            const [classeRows] = await pool.query(`
                SELECT c.id_classe, c.code_classe, c.intitule, e.nom_court AS entite
                FROM classes_dossiers c JOIN entites e ON e.id_entite=c.id_entite
                ORDER BY e.nom_court ASC, c.code_classe ASC`)

            const [rows] = await pool.query(`
                SELECT p.id_piece, p.titre,
                       c.id_classe, c.code_classe, c.intitule AS classe_intitule,
                       e.nom_court AS entite
                FROM pieces p
                JOIN classes_dossiers c ON c.id_classe=p.id_classe
                JOIN entites e ON e.id_entite=c.id_entite
                ${whereSql}
                ORDER BY e.nom_court ASC, c.code_classe ASC, p.titre ASC
            `, params)
            
            return res.status(400).render('pieces_list', {
                title: 'Pièces de dossiers',
                pieces: rows,
                classes: classeRows,
                filters: { id_classe: idClasse || '' },
                errorMessage: errorMessage
            })
        }
        
        // Si la pièce n'est pas utilisée, procéder à la suppression
        await pool.query('DELETE FROM pieces WHERE id_piece=?', [req.params.id])
        await writeLog(req.originalUrl, req.session?.user?.username)
        res.redirect('/pieces')
    } catch (err) { next(err) }
})

// Import form
router.get('/import', requireRole('Administrateur'), (req, res) => {
    res.render('pieces_import', { title: 'Importation de masse de pièces de dossiers' })
})

// Import process
router.post('/import', requireRole('Administrateur'), (req, res) => {
    // Placeholder for import logic
    res.render('pieces_import', { title: 'Importation de masse de pièces de dossiers', ok: true })
})

export default router


