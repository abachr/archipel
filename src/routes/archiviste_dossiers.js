import express from 'express'
import { body, validationResult } from 'express-validator'
import pool from '../db/pool.js'
import { requireRole, requireAnyRole } from './_middleware.js'
import { writeLog } from './_logger.js'
import path from 'path'
import fs from 'fs'
import multer from 'multer'

const router = express.Router()

// Encodage: laisser Express/body-parser fournir des chaînes en UTF-8 sans re-décodage latin1

// Fonction utilitaire pour nettoyer et préserver les caractères Unicode dans les noms de fichiers
function sanitizeFilename(filename) {
	// Remplacer les caractères non autorisés dans les noms de fichiers Windows
	// mais préserver les caractères Unicode comme l'arabe
	// Échapper les caractères de contrôle et les espaces en début/fin
	return filename
		.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
		.replace(/^[\s.]+|[\s.]+$/g, '')
		.trim()
}

// Fonction pour encoder correctement les noms de fichiers Unicode
function encodeFilename(filename) {
	try {
		// S'assurer que le nom de fichier est en UTF-8
		return Buffer.from(filename, 'utf8').toString('utf8')
	} catch (e) {
		// En cas d'erreur, retourner le nom tel quel
		return filename
	}
}

// Configuration multer pour l'upload de fichiers
const storage = multer.diskStorage({
	destination: (req, file, cb) => {
    const uploadPath = 'C:/archipel/documents'
		// Créer le dossier s'il n'existe pas
		if (!fs.existsSync(uploadPath)) {
			fs.mkdirSync(uploadPath, { recursive: true })
		}
		cb(null, uploadPath)
	},
	filename: (req, file, cb) => {
		// Le nom final sera renommé après insertion en base
		// Utiliser un nom temporaire basé sur timestamp pour éviter les problèmes d'encodage
		const timestamp = Date.now()
		const random = Math.random().toString(36).substring(7)
		cb(null, `temp_${timestamp}_${random}`)
	}
})

const upload = multer({ 
	storage: storage,
	limits: {
		fileSize: 50 * 1024 * 1024 // 50MB max
	},
	fileFilter: (req, file, cb) => {
		// Accepter tous les types de fichiers
		cb(null, true)
	}
})

// Classes par entité (AJAX pour la vue dossiers)
router.get('/archiviste/dossiers/classes', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const entiteId = req.query.id_entite ? String(req.query.id_entite).trim() : ''
		if (!entiteId) return res.json([])
		const [rows] = await pool.query(
			'SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC',
			[entiteId]
		)
		return res.json(rows)
	} catch (err) { next(err) }
})

// List
router.get('/archiviste/dossiers', requireRole('Archiviste'), async (req, res, next) => {
    try {
        const q = {
            id_entite: (req.query.id_entite || '').trim(),
            id_classe: (req.query.id_classe || '').trim(),
            id_dossier: (req.query.id_dossier || '').trim(),
            numero_uc: (req.query.numero_uc || '').trim(),
            objet_q: (req.query.objet_q || '').trim(),
            annee_debut: (req.query.annee_debut || '').trim(),
            annee_fin: (req.query.annee_fin || '').trim(),
            statut: (req.query.statut || '').trim(),
            exemplaire: (req.query.exemplaire || '').trim(),
            date_creation_min: (req.query.date_creation_min || '').trim(),
            date_creation_max: (req.query.date_creation_max || '').trim(),
            date_elimination_max: (req.query.date_elimination_max || '').trim(),
            // created_by_full_name removed from UI and filters
        }

        const where = []
        const params = []
        if (q.id_entite) { where.push('d.id_entite = ?'); params.push(Number(q.id_entite)) }
        if (q.id_classe) { where.push('d.id_classe = ?'); params.push(Number(q.id_classe)) }
        if (q.id_dossier) { where.push('d.id_dossier = ?'); params.push(Number(q.id_dossier)) }
        if (q.numero_uc) { where.push('d.numero_uc LIKE ?'); params.push('%' + q.numero_uc + '%') }
        if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
        if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(Number(q.annee_debut)) }
        if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(Number(q.annee_fin)) }
        if (q.statut) { where.push('d.statut = ?'); params.push(q.statut) }
        if (q.exemplaire) { where.push('d.exemplaire = ?'); params.push(q.exemplaire) }
        if (q.date_creation_min) { where.push('d.date_creation >= ?'); params.push(q.date_creation_min) }
        if (q.date_creation_max) { where.push('d.date_creation <= ?'); params.push(q.date_creation_max) }
        if (q.date_elimination_max) { where.push('(d.date_elimination IS NOT NULL AND d.date_elimination <= ?)'); params.push(q.date_elimination_max) }
        // created_by_full_name filter removed

        const sql = `
            SELECT d.*, e.nom_court AS entite, c.code_classe AS code_classe
            FROM dossiers d
            JOIN entites e ON e.id_entite=d.id_entite
            JOIN classes_dossiers c ON c.id_classe=d.id_classe
            ${where.length ? ('WHERE ' + where.join(' AND ')) : ''}
            ORDER BY d.id_dossier DESC
        `
        const [rows] = await pool.query(sql, params)

        const [[entites],[classes]] = await Promise.all([
            pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC'),
            q.id_entite
                ? pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [Number(q.id_entite)])
                : pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
        ])

        const errorMessage = req.session.errorMessage
        if (req.session.errorMessage) {
            delete req.session.errorMessage
        }
        res.render('dossiers_list', { 
            title: "Dossiers d'archives", 
            dossiers: rows, 
            errorMessage,
            entites,
            classes,
            filters: q,
            nonce: res.locals.nonce
        })
    } catch (err) { next(err) }
})

// Export CSV des dossiers avec les mêmes filtres
router.get('/archiviste/dossiers/export', requireRole('Archiviste'), async (req, res, next) => {
    try {
        const q = {
            id_entite: (req.query.id_entite || '').trim(),
            id_classe: (req.query.id_classe || '').trim(),
            numero_uc: (req.query.numero_uc || '').trim(),
            objet_q: (req.query.objet_q || '').trim(),
            annee_debut: (req.query.annee_debut || '').trim(),
            annee_fin: (req.query.annee_fin || '').trim(),
            statut: (req.query.statut || '').trim(),
            exemplaire: (req.query.exemplaire || '').trim()
        }
        const where = []
        const params = []
        if (q.id_entite) { where.push('d.id_entite = ?'); params.push(Number(q.id_entite)) }
        if (q.id_classe) { where.push('d.id_classe = ?'); params.push(Number(q.id_classe)) }
        if (q.numero_uc) { where.push('d.numero_uc LIKE ?'); params.push('%' + q.numero_uc + '%') }
        if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
        if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(Number(q.annee_debut)) }
        if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(Number(q.annee_fin)) }
        if (q.statut) { where.push('d.statut = ?'); params.push(q.statut) }
        if (q.exemplaire) { where.push('d.exemplaire = ?'); params.push(q.exemplaire) }

        const sql = `
            SELECT d.id_dossier, d.numero_uc, d.objet, e.nom_court AS entite, c.code_classe AS code_classe,
                   d.annee_debut, d.annee_fin, d.date_elimination, d.statut, d.exemplaire
            FROM dossiers d
            JOIN entites e ON e.id_entite=d.id_entite
            JOIN classes_dossiers c ON c.id_classe=d.id_classe
            ${where.length ? ('WHERE ' + where.join(' AND ')) : ''}
            ORDER BY d.id_dossier DESC
        `
        const [rows] = await pool.query(sql, params)

        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="dossiers_export.csv"')
        const header = ['id_dossier','numero_uc','objet','entite','code_classe','annee_debut','annee_fin','date_elimination','statut','exemplaire']
        const escapeCsv = (v) => {
            if (v === null || typeof v === 'undefined') return ''
            const s = String(v)
            if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
            return s
        }
        const lines = [header.join(',')]
        for (const r of rows) {
            lines.push([
                r.id_dossier,
                escapeCsv(r.numero_uc),
                escapeCsv(r.objet),
                escapeCsv(r.entite),
                escapeCsv(r.code_classe),
                r.annee_debut,
                r.annee_fin,
                (r.date_elimination ? String(r.date_elimination).slice(0,10) : ''),
                r.statut,
                r.exemplaire
            ].join(','))
        }
        res.send('\uFEFF' + lines.join('\n'))
    } catch (err) { next(err) }
})

// New form
router.get('/archiviste/dossiers/new', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
		res.render('dossiers_form', { title: 'Nouveau dossier', dossier: {}, entites, classes, errors: [] })
	} catch (err) { next(err) }
})

// Create
router.post('/archiviste/dossiers/new', requireRole('Archiviste'),
	body('numero_uc').trim().isLength({ min: 1, max: 64 }).withMessage('Numéro UC requis'),
	body('objet').trim().isLength({ min: 1, max: 255 }).withMessage('Objet requis'),
	body('id_entite').isInt({ min: 1 }).withMessage('Entité invalide'),
	body('id_classe').isInt({ min: 1 }).withMessage('Classe invalide'),
	body('annee_debut').isInt({ min: 0 }).withMessage('Année début invalide'),
	body('annee_fin').isInt({ min: 0 }).withMessage('Année fin invalide'),
	body().custom((value, { req }) => {
		const annee_debut = Number(req.body.annee_debut)
		const annee_fin = Number(req.body.annee_fin)
		if (annee_debut > annee_fin) {
			throw new Error('L\'année de début doit être inférieure ou égale à l\'année de fin')
		}
		return true
	}),
	body('date_communicabilite').optional({ checkFalsy: true }).isISO8601().withMessage('Date communicabilité invalide'),
	body('exemplaire').isIn(['P','S']).withMessage('Exemplaire invalide'),
	async (req, res, next) => {
		try {
			const errors = validationResult(req)
			const dossier = {
				numero_uc: req.body.numero_uc,
				objet: req.body.objet,
				id_entite: Number(req.body.id_entite),
				id_classe: Number(req.body.id_classe),
				annee_debut: Number(req.body.annee_debut),
				annee_fin: Number(req.body.annee_fin),
				date_communicabilite: req.body.date_communicabilite || null,
				exemplaire: req.body.exemplaire || 'P'
			}
			if (!errors.isEmpty()) {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
				return res.status(400).render('dossiers_form', { title: 'Nouveau dossier', dossier, entites, classes, errors: errors.array() })
			}
			// Compute elimination date: 31/12 of (annee_fin + duree_conservation + 1)
			const [clsRows] = await pool.query('SELECT duree_conservation FROM classes_dossiers WHERE id_classe=?', [dossier.id_classe])
			const duree = clsRows[0]?.duree_conservation || 0
			const eliminationYear = Number(dossier.annee_fin) + Number(duree) + 1
			const date_elimination_str = String(eliminationYear) + '-12-31'
			// numero_uc must NOT exist in positions
			const [[{ n: positionedCount }]] = await pool.query('SELECT COUNT(*) AS n FROM positions WHERE numero_uc=?', [dossier.numero_uc])
			if (positionedCount > 0) {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
				return res.status(400).render('dossiers_form', { title: 'Nouveau dossier', dossier, entites, classes, errors: [{ msg: "Cette UC est déjà positionnée, il n'est pas possible d'y ajouter un dossier" }] })
			}
			const [ins] = await pool.query(
				`INSERT INTO dossiers (numero_uc, objet, id_entite, id_classe, annee_debut, annee_fin, date_communicabilite, date_elimination, statut, exemplaire, operateur_crea)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'VER', 'P', ?)`,
				[
					dossier.numero_uc, dossier.objet, dossier.id_entite, dossier.id_classe,
					dossier.annee_debut, dossier.annee_fin,
					dossier.date_communicabilite, date_elimination_str,
					(req.session.user?.username || 'system')
				]
			)
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/archiviste/dossiers')
		} catch (err) {
			if (err && err.code === 'ER_DUP_ENTRY') {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
				return res.status(400).render('dossiers_form', { title: 'Nouveau dossier', dossier: req.body, entites, classes, errors: [{ msg: 'Numéro UC déjà utilisé.' }] })
			}
			next(err)
		}
	}
)

// Redirection pour Responsable administratif et Correspondant archives
router.get('/archiviste/dossiers/:id', (req, res, next) => {
	const user = req.session.user
	const groups = user?.groups ?? user?.group
	const groupsArr = Array.isArray(groups) ? groups : (groups ? [groups] : [])
	
	if (groupsArr.includes('Responsable administratif')) {
		return res.redirect(`/responsable/dossiers/${req.params.id}`)
	}
	if (groupsArr.includes('Correspondant archives')) {
		return res.redirect(`/correspondant/dossiers/${req.params.id}`)
	}
	next()
})

// Detail (Archiviste seulement)
router.get('/archiviste/dossiers/:id', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const [rows] = await pool.query(`
			SELECT d.*, e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule
			FROM dossiers d
			JOIN entites e ON e.id_entite=d.id_entite
			JOIN classes_dossiers c ON c.id_classe=d.id_classe
			WHERE d.id_dossier=?
		`, [req.params.id])
		if (!rows[0]) return res.sendStatus(404)
		
		// Récupérer les documents associés au dossier
		const [documents] = await pool.query(`
			SELECT id_document, intitule_document, fichier_associe
			FROM documents
			WHERE id_dossier=?
			ORDER BY intitule_document ASC
		`, [req.params.id])

		// Permissions utilisateur (voir_doc, ajout_doc, suppr_doc)
		const userId = req.session?.user?.id
		let voirDoc = 0, ajoutDoc = 0, supprDoc = 0
		if (userId) {
			const [[perms]] = await pool.query('SELECT voir_doc, ajout_doc, suppr_doc FROM users WHERE id=?', [userId])
			voirDoc = perms?.voir_doc || 0
			ajoutDoc = perms?.ajout_doc || 0
			supprDoc = perms?.suppr_doc || 0
		}

		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('dossiers_detail', { 
			title: `Dossier #${req.params.id}`, 
			dossier: rows[0], 
			documents: documents,
			user: req.session.user,
			id_reservation: req.query.id_reservation ? Number(req.query.id_reservation) : null,
			voirDoc,
			ajoutDoc,
			supprDoc
		})
	} catch (err) { next(err) }
})

// Edit form
router.get('/archiviste/dossiers/:id/edit', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const [rows] = await pool.query('SELECT * FROM dossiers WHERE id_dossier=?', [req.params.id])
		if (!rows[0]) return res.sendStatus(404)
		const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
		const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
		// Normaliser la date pour l'input type=date (yyyy-mm-dd)
		try {
			if (rows[0].date_communicabilite) {
				const raw = rows[0].date_communicabilite
				if (typeof raw === 'string' && raw.includes('/')) {
					const parts = raw.split('/')
					if (parts.length === 3) {
						const [dd, mm, yyyy] = parts
						rows[0].date_communicabilite = `${yyyy}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`
					}
				} else {
					const d = new Date(raw)
					if (!isNaN(d)) {
						const yyyy = d.getFullYear()
						const mm = String(d.getMonth() + 1).padStart(2, '0')
						const dd = String(d.getDate()).padStart(2, '0')
						rows[0].date_communicabilite = `${yyyy}-${mm}-${dd}`
					}
				}
			}
		} catch (_) {}
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('dossiers_form', { title: `Modifier le dossier : ${rows[0].id_dossier}`, dossier: rows[0], entites, classes, errors: [] })
	} catch (err) { next(err) }
})

// Update
router.post('/archiviste/dossiers/:id/edit', requireRole('Archiviste'),
	body('numero_uc').trim().isLength({ min: 1, max: 64 }).withMessage('Numéro UC requis'),
	body('objet').trim().isLength({ min: 1, max: 255 }).withMessage('Objet requis'),
	body('id_entite').isInt({ min: 1 }).withMessage('Entité invalide'),
	body('id_classe').isInt({ min: 1 }).withMessage('Classe invalide'),
	body('annee_debut').isInt({ min: 0 }).withMessage('Année début invalide'),
	body('annee_fin').isInt({ min: 0 }).withMessage('Année fin invalide'),
	body().custom((value, { req }) => {
		const annee_debut = Number(req.body.annee_debut)
		const annee_fin = Number(req.body.annee_fin)
		if (annee_debut > annee_fin) {
			throw new Error('L\'année de début doit être inférieure ou égale à l\'année de fin')
		}
		return true
	}),
	body('date_communicabilite').optional({ checkFalsy: true }).isISO8601().withMessage('Date communicabilité invalide'),
	body('exemplaire').isIn(['P','S']).withMessage('Exemplaire invalide'),
	async (req, res, next) => {
		try {
			const errors = validationResult(req)
			const dossier = {
				id_dossier: req.params.id,
				numero_uc: req.body.numero_uc,
				objet: req.body.objet,
				id_entite: Number(req.body.id_entite),
				id_classe: Number(req.body.id_classe),
				annee_debut: Number(req.body.annee_debut),
				annee_fin: Number(req.body.annee_fin),
				date_communicabilite: req.body.date_communicabilite || null,
				exemplaire: req.body.exemplaire
			}
			if (!errors.isEmpty()) {
				const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
				const [classes] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers ORDER BY code_classe ASC')
				return res.status(400).render('dossiers_form', { title: 'Modifier un dossier', dossier, entites, classes, errors: errors.array() })
			}
			// recompute date_elimination: 31/12 of (annee_fin + duree_conservation + 1)
			const [clsRows] = await pool.query('SELECT duree_conservation FROM classes_dossiers WHERE id_classe=?', [dossier.id_classe])
			const duree = clsRows[0]?.duree_conservation || 0
			const eliminationYear = Number(dossier.annee_fin) + Number(duree) + 1
			const date_elimination_str = String(eliminationYear) + '-12-31'
			await pool.query(
				`UPDATE dossiers SET numero_uc=?, objet=?, id_entite=?, id_classe=?, annee_debut=?, annee_fin=?, date_communicabilite=?, date_elimination=?, exemplaire=? WHERE id_dossier=?`,
				[
					dossier.numero_uc, dossier.objet, dossier.id_entite, dossier.id_classe,
					dossier.annee_debut, dossier.annee_fin,
					dossier.date_communicabilite, date_elimination_str,
					dossier.exemplaire, dossier.id_dossier
				]
			)
			await writeLog(req.originalUrl, req.session?.user?.username)
			res.redirect('/archiviste/dossiers')
		} catch (err) { next(err) }
	}
)

// Delete
router.post('/archiviste/dossiers/:id/delete', requireRole('Archiviste'), async (req, res, next) => {
	try {
		// Vérifier s'il y a des pièces de dossier qui référencent ce dossier
		const [piecesRows] = await pool.query('SELECT COUNT(*) as count FROM dossiers_pieces WHERE id_dossier = ?', [req.params.id])
		const piecesCount = piecesRows[0].count
		
		// Vérifier s'il y a des documents qui référencent ce dossier
		const [documentsRows] = await pool.query('SELECT COUNT(*) as count FROM documents WHERE id_dossier = ?', [req.params.id])
		const documentsCount = documentsRows[0].count
		
		if (piecesCount > 0 || documentsCount > 0) {
			// Récupérer les informations du dossier pour l'erreur
			const [dossierRows] = await pool.query(`
				SELECT d.uc, d.objet, e.nom_court AS entite
				FROM dossiers d
				JOIN entites e ON e.id_entite = d.id_entite
				WHERE d.id_dossier = ?
			`, [req.params.id])
			
			const dossier = dossierRows[0]
			let errorMessage = `Impossible de supprimer le dossier "${dossier.uc} - ${dossier.objet}" (${dossier.entite}) car il a des éléments associés : `
			
			const elements = []
			if (piecesCount > 0) {
				elements.push(`${piecesCount} pièce(s) de dossier`)
			}
			if (documentsCount > 0) {
				elements.push(`${documentsCount} document(s)`)
			}
			
			errorMessage += elements.join(' et ') + '.'
			
			// Rediriger vers la liste avec le message d'erreur
			req.session.errorMessage = errorMessage
			return res.redirect('/archiviste/dossiers')
		}
		
		await pool.query('DELETE FROM dossiers WHERE id_dossier=?', [req.params.id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/archiviste/dossiers')
	} catch (err) { next(err) }
})

// Serve files with access control
router.get('/documents/:filename', requireAnyRole('Responsable administratif', 'Correspondant archives'), async (req, res, next) => {
	try {
		const filename = req.params.filename
        const filePath = path.join('C:/archipel/documents', filename)
		
		// Vérifier que le fichier existe
		if (!fs.existsSync(filePath)) {
			return res.status(404).send('Fichier non trouvé')
		}
		
		// Vérifier que le fichier est dans la base de données (sécurité)
		const [rows] = await pool.query('SELECT id_document FROM documents WHERE fichier_associe = ?', [filename])
		if (rows.length === 0) {
			return res.status(403).send('Accès non autorisé')
		}
		
		// Log de l'accès au fichier
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		// Servir le fichier
		res.download(filePath, filename)
	} catch (err) { next(err) }
})

// Route pour afficher les documents d'un dossier
router.get('/archiviste/dossiers/:id/documents', requireRole('Archiviste'), async (req, res, next) => {
	try {
		// Récupérer les informations du dossier
		const [dossierRows] = await pool.query(`
			SELECT d.*, e.nom_court AS entite, c.code_classe AS code_classe
			FROM dossiers d
			JOIN entites e ON e.id_entite=d.id_entite
			JOIN classes_dossiers c ON c.id_classe=d.id_classe
			WHERE d.id_dossier=?
		`, [req.params.id])
		
		if (!dossierRows[0]) return res.sendStatus(404)
		
		// Récupérer les documents associés au dossier
		const [documents] = await pool.query(`
			SELECT id_document, intitule_document, fichier_associe, extension
			FROM documents
			WHERE id_dossier=?
			ORDER BY intitule_document ASC
		`, [req.params.id])
		
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('dossiers_documents', { 
			title: `Documents du dossier #${req.params.id}`, 
			dossier: dossierRows[0], 
			documents: documents,
			user: req.session.user,
			nonce: res.locals.nonce
		})
	} catch (err) { next(err) }
})

// Middleware pour gérer les erreurs Multer
const handleMulterError = (err, req, res, next) => {
	if (err instanceof multer.MulterError) {
		if (err.code === 'LIMIT_FILE_SIZE') {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=fichier_trop_volumineux`)
		}
	}
	next(err)
}

// Route pour ajouter un document
router.post('/archiviste/dossiers/:id/documents', requireRole('Archiviste'), upload.single('fichier'), handleMulterError, async (req, res, next) => {
	try {
		// Vérifier si l'erreur est liée à la taille du fichier
		if (req.file === undefined && req.body.fichier) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=fichier_trop_volumineux`)
		}
		
		const { intitule_document } = req.body
		
		if (!intitule_document) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=champ_requis`)
		}

		// Exiger un fichier si la colonne fichier_associe ne peut pas être NULL
		if (!req.file) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=fichier_requis`)
		}

		// Préparer les métadonnées du fichier
		let originalName = req.file.originalname
		try { originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8') } catch (_) {}
		const extWithDot = path.extname(originalName)
		const baseName = path.basename(originalName, extWithDot)
		const cleanBaseName = sanitizeFilename(baseName)
		const extensionOnly = (extWithDot || '').replace(/^\./, '') || 'pdf'
		const fichierAssocie = originalName

		// Insérer le document en base AVEC fichier_associe/extension non null
		const operateurId = req.session?.user?.id || null
		const [result] = await pool.query(`
			INSERT INTO documents (id_dossier, intitule_document, fichier_associe, extension, operateur) 
			VALUES (?, ?, ?, ?, ?)
		`, [req.params.id, intitule_document, fichierAssocie, extensionOnly, operateurId])

		await writeLog(req.originalUrl, req.session?.user?.username)

		const documentId = result.insertId

        // Renommer le fichier temp -> C:/archipel/documents/{id}.{ext}
		const oldPath = req.file.path
        const finalPath = path.join('C:/archipel/documents', `${documentId}.${extensionOnly}`)
		try {
			const fileBuffer = fs.readFileSync(oldPath)
			fs.writeFileSync(finalPath, fileBuffer)
			fs.unlinkSync(oldPath)
		} catch (fileErr) {
			// Nettoyage: supprimer l'enregistrement si l'écriture échoue
			try { await pool.query('DELETE FROM documents WHERE id_document=?', [documentId]) } catch(_) {}
			if (fs.existsSync(oldPath)) { try { fs.unlinkSync(oldPath) } catch(_) {} }
			if (fs.existsSync(finalPath)) { try { fs.unlinkSync(finalPath) } catch(_) {} }
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=erreur_ecriture_fichier`)
		}

		await writeLog(`/archiviste/dossiers/${req.params.id}/documents`, req.session?.user?.username)
		return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?success=document_ajoute`)
	} catch (err) { 
		// Supprimer le fichier temporaire en cas d'erreur
		if (req.file && fs.existsSync(req.file.path)) {
			fs.unlinkSync(req.file.path)
		}
		next(err) 
	}
})

// Route pour modifier un document
router.post('/archiviste/dossiers/:id/documents/:docId/edit', requireRole('Archiviste'), upload.single('fichier'), async (req, res, next) => {
	try {
		const { intitule_document } = req.body
		
		if (!intitule_document) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=champ_requis`)
		}
		
		// Récupérer les informations actuelles du document
		const [currentDoc] = await pool.query(`
			SELECT fichier_associe, extension FROM documents 
			WHERE id_document=? AND id_dossier=?
		`, [req.params.docId, req.params.id])
		
		if (!currentDoc[0]) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=document_non_trouve`)
		}
		
		let fichierAssocie = currentDoc[0].fichier_associe
		let extensionOnly = currentDoc[0].extension
		
		// Si un nouveau fichier a été uploadé
		if (req.file) {
			// Supprimer l'ancien fichier s'il existe
			if (extensionOnly) {
                const oldFilePath = path.join('C:/archipel/documents', `${req.params.docId}.${extensionOnly}`)
				if (fs.existsSync(oldFilePath)) {
					fs.unlinkSync(oldFilePath)
				}
			}
			
			// Récupérer le nom du fichier original avec gestion UTF-8
			const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8')
			const extWithDot = path.extname(originalName)
			const baseName = path.basename(originalName, extWithDot)
			
			
			// Créer un nom de fichier unique avec l'ID du document
			const cleanBaseName = sanitizeFilename(baseName)
			const newBaseName = `${cleanBaseName}_${req.params.docId}`
			extensionOnly = (extWithDot || '').replace(/^\./, '')
			fichierAssocie = originalName
			
			
			// Renommer le fichier en préservant les caractères Unicode
			const oldPath = req.file.path
            const newPath = path.join('C:/archipel/documents', `${req.params.docId}.${extensionOnly || 'pdf'}`)
			
			try {
				// Lire le fichier et l'écrire avec le nouveau nom pour préserver l'encodage
				const fileBuffer = fs.readFileSync(oldPath)
				fs.writeFileSync(newPath, fileBuffer)
				fs.unlinkSync(oldPath)
			} catch (fileErr) {
				// En cas d'erreur de renommage, supprimer les fichiers temporaires
				if (fs.existsSync(oldPath)) {
					fs.unlinkSync(oldPath)
				}
				if (fs.existsSync(newPath)) {
					fs.unlinkSync(newPath)
				}
				throw fileErr
			}
		}
		
		// Mettre à jour la base de données
		
		await pool.query(`
			UPDATE documents 
			SET intitule_document=?, fichier_associe=?, extension=? 
			WHERE id_document=? AND id_dossier=?
		`, [req.body.intitule_document, fichierAssocie, extensionOnly, req.params.docId, req.params.id])
		
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect(`/archiviste/dossiers/${req.params.id}/documents?success=document_modifie`)
	} catch (err) { 
		// Supprimer le fichier temporaire en cas d'erreur
		if (req.file && fs.existsSync(req.file.path)) {
			fs.unlinkSync(req.file.path)
		}
		next(err) 
	}
})

// Route pour supprimer un document
router.post('/archiviste/dossiers/:id/documents/:docId/delete', requireRole('Archiviste'), async (req, res, next) => {
	try {
		// Récupérer le nom du fichier physique avant suppression
		const [docToDelete] = await pool.query(`
			SELECT extension, intitule_document, fichier_associe FROM documents 
			WHERE id_document=? AND id_dossier=?
		`, [req.params.docId, req.params.id])
		
		if (!docToDelete[0]) {
			return res.redirect(`/archiviste/dossiers/${req.params.id}/documents?error=document_non_trouve`)
		}
		
		// Supprimer le document de la base de données
		await pool.query(`
			DELETE FROM documents 
			WHERE id_document=? AND id_dossier=?
		`, [req.params.docId, req.params.id])
		
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		// Supprimer le fichier physique s'il existe
		if (docToDelete[0].extension) {
            const filePath = path.join('C:/archipel/documents', `${req.params.docId}.${docToDelete[0].extension}`)
			
			if (fs.existsSync(filePath)) {
				fs.unlinkSync(filePath)
			}
		}
		
		await writeLog(`/archiviste/dossiers/${req.params.id}/documents`, req.session?.user?.username)
		
		res.redirect(`/archiviste/dossiers/${req.params.id}/documents?success=document_supprime`)
	} catch (err) { 
		next(err) 
	}
})

// Route pour télécharger un fichier de document
router.get('/archiviste/documents/:id/download', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const idDoc = Number(req.params.id)
		if (!idDoc) return res.status(404).send('Document non trouvé')
		
		// Récupérer l'extension et le nom original
		const [[docInfo]] = await pool.query(`
			SELECT d.extension, d.fichier_associe 
			FROM documents d WHERE d.id_document=?
		`, [idDoc])
		if (!docInfo) return res.status(404).send('Document non trouvé')
        const filePath = path.join('C:/archipel/documents', `${idDoc}.${docInfo.extension}`)
		
		// Vérifier que le fichier existe
		if (!fs.existsSync(filePath)) {
			return res.status(404).send('Fichier non trouvé')
		}
		
		// Récupérer les informations du document pour le log
		await writeLog(`/archiviste/documents/${idDoc}/download`, req.session?.user?.username)
		
		// Servir le fichier avec le nom original si disponible
		const originalName = docInfo?.fichier_associe || `${idDoc}.${docInfo.extension}`
		
		// Gérer l'encodage pour les caractères Unicode (arabe, etc.)
		try {
			// Encoder le nom de fichier pour l'en-tête HTTP
			const encodedName = encodeURIComponent(originalName)
			res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`)
			
			// Servir le fichier
			res.download(filePath, originalName)
		} catch (encodingErr) {
			// En cas d'erreur d'encodage, utiliser un nom de fichier sécurisé
			const safeName = originalName.replace(/[^\w\s.-]/g, '_') || 'document'
			res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`)
			res.download(filePath, safeName)
		}
	} catch (err) { next(err) }
})

// Route de debug pour tester l'encodage des noms arabes
router.get('/archiviste/debug/encoding/:filename', requireRole('Archiviste'), (req, res) => {
	const filename = req.params.filename
	res.json({
		original: filename,
		sanitized: sanitizeFilename(filename),
		encoded: encodeFilename(filename),
		uriEncoded: encodeURIComponent(filename),
		buffer: Buffer.from(filename, 'utf8').toString('hex')
	})
})

// Route pour afficher les pièces d'un dossier
router.get('/archiviste/dossiers/:id/pieces', requireRole('Archiviste'), async (req, res, next) => {
	try {
		
		// Récupérer les informations du dossier
		const [dossierRows] = await pool.query(`
			SELECT d.*, cd.code_classe, cd.intitule as intitule_classe, e.nom_court
			FROM dossiers d
			LEFT JOIN classes_dossiers cd ON d.id_classe = cd.id_classe
			LEFT JOIN entites e ON d.id_entite = e.id_entite
			WHERE d.id_dossier = ?
		`, [req.params.id])
		
		if (!dossierRows[0]) {
			return res.sendStatus(404)
		}
		
		// Récupérer les pièces disponibles pour la classe du dossier
		const [pieces] = await pool.query(`
			SELECT id_piece, titre
			FROM pieces
			WHERE id_classe = ?
			ORDER BY titre ASC
		`, [dossierRows[0].id_classe])
		
		
		// Récupérer les pièces déjà associées au dossier
		const [piecesAssociees] = await pool.query(`
			SELECT id_piece
			FROM dossiers_pieces
			WHERE id_dossier = ?
		`, [req.params.id])
		
		
		// Créer un Set pour un accès rapide
		const piecesAssocieesSet = new Set(piecesAssociees.map(p => p.id_piece))
		
		// Marquer les pièces comme cochées si elles sont associées
		const piecesAvecEtat = pieces.map(piece => ({
			...piece,
			estCochee: piecesAssocieesSet.has(piece.id_piece)
		}))
		
		
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.render('dossiers_pieces', { 
			title: `Pièces du dossier #${req.params.id}`, 
			dossier: dossierRows[0], 
			pieces: piecesAvecEtat,
			user: req.session.user,
			nonce: res.locals.nonce
		})
	} catch (err) { 
		console.error('Erreur lors de la consultation des pièces:', err)
		next(err) 
	}
})

// Route pour enregistrer les pièces d'un dossier
router.post('/archiviste/dossiers/:id/pieces', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const dossierId = req.params.id
		// Normaliser piecesSelectionnees en array (peut être string si une seule pièce)
		let piecesSelectionnees = req.body.pieces || []
		if (typeof piecesSelectionnees === 'string') {
			piecesSelectionnees = [piecesSelectionnees]
		}
		if (!Array.isArray(piecesSelectionnees)) {
			piecesSelectionnees = []
		}
		
		// Vérifier que le dossier existe
		const [dossierRows] = await pool.query(`
			SELECT id_dossier, id_classe
			FROM dossiers
			WHERE id_dossier = ?
		`, [dossierId])
		
		if (!dossierRows[0]) {
			return res.redirect(`/archiviste/dossiers?error=dossier_non_trouve`)
		}
		
		// Vérifier si la table dossiers_pieces existe
		try {
			await pool.query('SELECT 1 FROM dossiers_pieces LIMIT 1')
		} catch (tableErr) {
			console.error('Table dossiers_pieces n\'existe pas:', tableErr.message)
			// Créer la table si elle n'existe pas
			await pool.query(`
				CREATE TABLE IF NOT EXISTS dossiers_pieces (
					id_dossier INT NOT NULL,
					id_piece INT NOT NULL,
					PRIMARY KEY (id_dossier, id_piece),
					CONSTRAINT fk_dossiers_pieces_dossier FOREIGN KEY (id_dossier) REFERENCES dossiers(id_dossier) ON DELETE CASCADE,
					CONSTRAINT fk_dossiers_pieces_piece FOREIGN KEY (id_piece) REFERENCES pieces(id_piece) ON DELETE CASCADE
				) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
			`)
		}
		
		// Supprimer toutes les associations existantes pour ce dossier
		await pool.query(`
			DELETE FROM dossiers_pieces
			WHERE id_dossier = ?
		`, [dossierId])
		
		
		// Ajouter les nouvelles associations
		if (piecesSelectionnees.length > 0) {
			const values = piecesSelectionnees.map(idPiece => [dossierId, idPiece])
			
			await pool.query(`
				INSERT INTO dossiers_pieces (id_dossier, id_piece)
				VALUES ?
			`, [values])
			
		}
		
		try {
			await writeLog(`/archiviste/dossiers/${dossierId}/pieces`, req.session?.user?.username)
		} catch (logErr) {
			console.error('Erreur lors de l\'enregistrement du log:', logErr)
			// Continuer même si le log échoue
		}
		
		res.redirect(`/archiviste/dossiers/${dossierId}/pieces?success=pieces_enregistrees`)
	} catch (err) { 
		console.error('Erreur lors de l\'enregistrement des pièces:', err)
		console.error('Stack trace:', err.stack)
		next(err) 
	}
})

export default router

