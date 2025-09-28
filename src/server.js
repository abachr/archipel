import express from 'express'
import path from 'path'
import { fileURLToPath } from 'url'
import session from 'express-session'
import morgan from 'morgan'
import helmet from 'helmet'
import compression from 'compression'
import methodOverride from 'method-override'
import dotenv from 'dotenv'
import dayjs from 'dayjs'
import fs from 'fs'
import crypto from 'crypto'

import entitiesRouter from './routes/entities.js'
import authRouter from './routes/auth.js'
import archivisteRouter from './routes/archiviste.js'
import usersRouter from './routes/users.js'
import classesRouter from './routes/classes.js'
import depotsRouter from './routes/depots.js'
import sallesRouter from './routes/salles.js'
// import indexDocsRouter from './routes/index_docs.js'
import historyRouter from './routes/history.js'
import adminImportRouter from './routes/admin_import.js'
import archivisteDossiersRouter from './routes/archiviste_dossiers.js'
import archivisteCommunicationRouter from './routes/archiviste_communication.js'
import correspondantRouter from './routes/correspondant.js'
import responsableRouter from './routes/responsable.js'
import archivisteExportRouter from './routes/archiviste_export.js'
import adminBackupRouter from './routes/admin_backup.js'
import apiRouter from './routes/api.js'
import piecesRouter from './routes/pieces.js'
import ejsLayouts from 'express-ejs-layouts'
import pool, { initializeSchemaIfNeeded, isReady } from './db/pool.js'

dotenv.config()

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()

app.set('view engine', 'ejs')
app.set('views', path.join(__dirname, 'views'))
app.set('layout', 'layout')
app.use(ejsLayouts)

// Configuration pour gérer l'encodage UTF-8
app.use(express.urlencoded({ 
	extended: true, 
	limit: '50mb',
	type: 'application/x-www-form-urlencoded',
	parameterLimit: 1000
}))
app.use(express.json({ 
	limit: '50mb',
	type: 'application/json'
}))

// Middleware pour forcer l'encodage UTF-8 (seulement pour les pages HTML)
app.use((req, res, next) => {
	// Ne pas forcer le Content-Type pour les fichiers statiques (CSS, JS, images, etc.)
	if (!req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
		res.setHeader('Content-Type', 'text/html; charset=utf-8')
	}
	next()
})

app.use(methodOverride('_method'))
// Configuration Helmet avec nonce pour les scripts inline
app.use((req, res, next) => {
	res.locals.nonce = crypto.randomBytes(16).toString('base64')
	next()
})

app.use(helmet({
	contentSecurityPolicy: {
		directives: {
			defaultSrc: ["'self'"],
			styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
			scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.nonce}'`],
			imgSrc: ["'self'", "data:", "https:"],
			connectSrc: ["'self'"],
			fontSrc: ["'self'", "https://fonts.gstatic.com"],
			objectSrc: ["'none'"],
			mediaSrc: ["'self'"],
			frameSrc: ["'none'"],
		},
	},
}))
app.use(compression())
app.use(morgan('dev'))
app.use(express.static(path.join(__dirname, 'public')))

// Middleware pour sauvegarder les données originales pour les routes /pieces
app.use((req, res, next) => {
    if (req.method === 'POST' && (req.url.includes('/pieces/') || req.url.includes('/users/')) && req.body && typeof req.body === 'object') {
		req.originalBody = {}
		for (const key in req.body) {
			if (typeof req.body[key] === 'string') {
				req.originalBody[key] = req.body[key]
			}
		}
	}
	next()
})

// Route pour servir les documents uploadés avec contrôle d'accès
app.get('/uploads/documents/:filename', (req, res, next) => {
	// Vérifier que l'utilisateur est connecté
	if (!req.session.user) {
		return res.status(401).send('Accès non autorisé')
	}
	
	// Vérifier que l'utilisateur a le bon rôle
	const user = req.session.user
	const allowedRoles = ['Correspondant archives', 'Archiviste', 'Administrateur']
	const hasRole = user.group === allowedRoles[0] || 
		(Array.isArray(user.group) && user.group.some(g => allowedRoles.includes(g)))
	
	if (!hasRole) {
		return res.status(403).send('Accès refusé')
	}
	
	// Servir le fichier
	const filePath = path.join(__dirname, 'public', 'uploads', 'documents', req.params.filename)
	res.sendFile(filePath, (err) => {
		if (err) {
			console.log('Erreur lors du téléchargement du fichier:', err.message)
			res.status(404).send('Fichier non trouvé')
		}
	})
})

app.use(session({
	secret: process.env.SESSION_SECRET || 'archipel-secret',
	resave: false,
	saveUninitialized: true,
	cookie: { secure: false }
}))

// Fake auth middleware: sets a default user/group for layout rendering
app.use((req, res, next) => {
	res.locals.currentUser = req.session.user || null
	res.locals.today = dayjs().format('DD/MM/YYYY')
	next()
})

// Auth routes
app.use(authRouter)

app.get('/', async (req, res, next) => {
	try {
		const user = req.session.user
		const groups = user?.groups ?? user?.group
		const groupsArr = Array.isArray(groups) ? groups : (groups ? [groups] : [])
		const isArchiviste = groupsArr.includes('Archiviste')
		const isAdmin = groupsArr.includes('Administrateur')
		const isResponsable = groupsArr.includes('Responsable administratif')
		const isCorrespondant = groupsArr.includes('Correspondant archives')

		// Redirection pour les groupes sans tableau de bord (seulement pour la route racine)
		if (isResponsable && req.path === '/') {
			return res.redirect('/responsable/profil')
		}
		if (isCorrespondant && req.path === '/') {
			return res.redirect('/correspondant/profil')
		}

		if (isArchiviste && !isAdmin) {
			// Tableau de bord spécifique pour Archiviste
			const archivisteStats = {
				dossiers_par_entites: [],
				dossiers_reserves: 0,
				dossiers_preleves_retard: 0,
				dossiers_preleves_total: 0,
				documents_total: 0,
				documents_orphelins: 0,
				dossiers_positionnes: 0,
				dossiers_non_positionnes: 0,
				classes_total: 0,
				classes_orphelines: 0,
				recherches_12_mois: [],
				dossiers_total: 0,
				dossiers_eliminables: 0,
				taux_occupation_depots: 0
			}

			if (isReady()) {
				// Nombre de dossiers par entités
				const [dossiersParEntites] = await pool.query(`
					SELECT e.nom_court, COUNT(d.id_dossier) as nb_dossiers
					FROM entites e
					LEFT JOIN dossiers d ON e.id_entite = d.id_entite
					GROUP BY e.id_entite, e.nom_court
					ORDER BY nb_dossiers DESC
				`)

				// Dossiers réservés
				const [dossiersReserves] = await pool.query(`
					SELECT COUNT(*) as n FROM dossiers WHERE statut = 'RES'
				`)

				// Dossiers prélevés en retard/total
				const [dossiersPrelevesTotal] = await pool.query(`
					SELECT COUNT(*) as n FROM prelevements WHERE statut = 'en_cours'
				`)
				
				const [dossiersPrelevesRetard] = await pool.query(`
					SELECT COUNT(*) as n FROM prelevements p
					JOIN dossiers d ON p.id_dossier = d.id_dossier
					WHERE p.statut = 'en_cours' 
					AND d.statut = 'PRE' 
					AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE()
				`)

				// Documents total/orphelins
				// Total = Nombre de fichiers dans c:\archipel\documents
				// Orphelins = Fichiers physiques - Documents référencés
				const documentsDir = path.join(__dirname, '..', 'documents')
				let totalFichiersPhysiques = 0
				let fichiersOrphelins = 0
				
				try {
					if (fs.existsSync(documentsDir)) {
						const fichiers = fs.readdirSync(documentsDir)
						totalFichiersPhysiques = fichiers.filter(fichier => 
							!fichier.startsWith('.') && 
							fs.statSync(path.join(documentsDir, fichier)).isFile()
						).length
						
						// Nombre de documents référencés dans la base (avec fichier associé)
						const [documentsAvecFichier] = await pool.query(`
							SELECT COUNT(*) as n FROM documents WHERE fichier_associe IS NOT NULL
						`)
						const nbDocumentsRefs = documentsAvecFichier[0]?.n || 0
						
						// Documents orphelins = Fichiers physiques - Documents référencés
						fichiersOrphelins = Math.max(0, totalFichiersPhysiques - nbDocumentsRefs)
					}
				} catch (err) {
					console.error('Erreur lors de la vérification des fichiers orphelins:', err)
				}

				// Dossiers positionnés/non positionnés
				const [dossiersPositionnes] = await pool.query(`
					SELECT COUNT(*) as n FROM dossiers WHERE statut IN ('POS', 'RES', 'PRE')
				`)
				const [dossiersNonPositionnes] = await pool.query(`
					SELECT COUNT(*) as n FROM dossiers WHERE statut = 'VER'
				`)

				// Classes totales/orphelines
				const [classesTotal] = await pool.query(`
					SELECT COUNT(*) as n FROM classes_dossiers
				`)
				const [classesOrphelines] = await pool.query(`
					SELECT COUNT(*) as n FROM classes_dossiers c
					LEFT JOIN dossiers d ON c.id_classe = d.id_classe
					WHERE d.id_dossier IS NULL
				`)

				// Recherches des 12 derniers mois
				const [recherches12Mois] = await pool.query(`
					SELECT 
						DATE_FORMAT(date, '%Y-%m') as mois,
						COUNT(*) as nb_recherches
					FROM logs 
					WHERE url LIKE '%/recherche?%'
					AND date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
					GROUP BY DATE_FORMAT(date, '%Y-%m')
					ORDER BY mois ASC
				`)

				// Dossiers total/éliminables
				const [dossiersTotal] = await pool.query(`
					SELECT COUNT(*) as n FROM dossiers
				`)
				const [dossiersEliminables] = await pool.query(`
					SELECT COUNT(*) as n FROM dossiers 
					WHERE date_elimination < CURDATE()
				`)

				// Taux d'occupation des dépôts
				const [tauxOccupation] = await pool.query(`
					SELECT 
						COUNT(p.numero_uc) as nb_uc,
						SUM(s.capacite_tablette) as capacite_totale
					FROM positions p
					JOIN salles s ON p.id_salle = s.id_salle
				`)

				archivisteStats.dossiers_par_entites = dossiersParEntites
				archivisteStats.dossiers_reserves = dossiersReserves[0]?.n || 0
				archivisteStats.dossiers_preleves_total = dossiersPrelevesTotal[0]?.n || 0
				archivisteStats.dossiers_preleves_retard = dossiersPrelevesRetard[0]?.n || 0
				archivisteStats.documents_total = totalFichiersPhysiques
				archivisteStats.documents_orphelins = fichiersOrphelins
				archivisteStats.dossiers_positionnes = dossiersPositionnes[0]?.n || 0
				archivisteStats.dossiers_non_positionnes = dossiersNonPositionnes[0]?.n || 0
				archivisteStats.classes_total = classesTotal[0]?.n || 0
				archivisteStats.classes_orphelines = classesOrphelines[0]?.n || 0
				archivisteStats.recherches_12_mois = recherches12Mois
				archivisteStats.dossiers_total = dossiersTotal[0]?.n || 0
				archivisteStats.dossiers_eliminables = dossiersEliminables[0]?.n || 0
				
				// Calcul du taux d'occupation des dépôts
				const nbUc = tauxOccupation[0]?.nb_uc || 0
				const capaciteTotale = tauxOccupation[0]?.capacite_totale || 1
				archivisteStats.taux_occupation_depots = capaciteTotale > 0 ? Math.round((nbUc / capaciteTotale) * 100) : 0
			}

			res.render('archiviste_dashboard', { title: 'Tableau de bord Archiviste', stats: archivisteStats })
		} else {
			// Tableau de bord Administrateur (existant)
			const stats = {
				entites_total: 0,
				entites_orphelines: 0,
				users_total: 0,
				users_actifs: 0,
				classes_total: 0,
				classes_orphelines: 0,
				depots_total: 0,
				depots_orphelins: 0,
				salles_total: 0
			}
			if (isReady()) {
				const queries = [
					pool.query('SELECT COUNT(*) AS n FROM entites'),
					pool.query(`SELECT COUNT(*) AS n FROM entites e LEFT JOIN classes_dossiers c ON c.id_entite=e.id_entite WHERE c.id_classe IS NULL`),
					pool.query('SELECT COUNT(*) AS n FROM users'),
					pool.query('SELECT COUNT(*) AS n FROM users WHERE actif=1'),
					pool.query('SELECT COUNT(*) AS n FROM classes_dossiers'),
					pool.query(`SELECT COUNT(*) AS n FROM classes_dossiers c LEFT JOIN dossiers d ON d.id_classe=c.id_classe WHERE d.id_dossier IS NULL`),
					pool.query('SELECT COUNT(*) AS n FROM depots'),
					pool.query(`SELECT COUNT(*) AS n FROM depots d LEFT JOIN salles s ON s.id_depot=d.id_depot WHERE s.id_salle IS NULL`),
					pool.query('SELECT COUNT(*) AS n FROM salles')
				]
				const results = await Promise.all(queries)
				stats.entites_total = results[0][0][0]?.n || 0
				stats.entites_orphelines = results[1][0][0]?.n || 0
				stats.users_total = results[2][0][0]?.n || 0
				stats.users_actifs = results[3][0][0]?.n || 0
				stats.classes_total = results[4][0][0]?.n || 0
				stats.classes_orphelines = results[5][0][0]?.n || 0
				stats.depots_total = results[6][0][0]?.n || 0
				stats.depots_orphelins = results[7][0][0]?.n || 0
				stats.salles_total = results[8][0][0]?.n || 0
			}
			res.render('admin_dashboard', { title: 'Tableau de bord Administrateur', stats })
		}
	} catch (err) {
		next(err)
	}
})

// Route de profil pour Administrateurs et Archivistes
app.get('/profil', async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')

		const groups = user?.groups ?? user?.group
		const groupsArr = Array.isArray(groups) ? groups : (groups ? [groups] : [])
		const isAdmin = groupsArr.includes('Administrateur')
		const isArchiviste = groupsArr.includes('Archiviste')

		// Vérifier que l'utilisateur est Admin ou Archiviste
		if (!isAdmin && !isArchiviste) {
			return res.redirect('/')
		}

		// Entités de l'utilisateur
		const [entRows] = await pool.query(`
			SELECT e.nom_court FROM user_entites ue
			JOIN entites e ON e.id_entite=ue.entite_id
			WHERE ue.user_id=?
			ORDER BY e.nom_court ASC
		`, [user.id])

		// Réservations en cours (du user)
		const [[resRes]] = await pool.query(
			`SELECT COUNT(*) AS n FROM reservations WHERE id_user=? AND statut='en_cours'`,
			[user.id]
		)

		// Prélèvements en cours (du user)
		const [[resPrelEnCours]] = await pool.query(
			`SELECT COUNT(*) AS n FROM prelevements WHERE id_user=? AND statut='en_cours'`,
			[user.id]
		)

		// Prélèvements en retard (du user)
		const [[resPrelRetard]] = await pool.query(
			`SELECT COUNT(*) AS n
			 FROM prelevements p
			 WHERE p.id_user=? AND p.statut='en_cours'
			 AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE()`,
			[user.id]
		)

		// Récupérer les permissions de l'utilisateur
		const [[userPerms]] = await pool.query(
			`SELECT voir_doc, ajout_doc, suppr_doc FROM users WHERE id=?`,
			[user.id]
		)

		res.render('profil', {
			title: 'Mon profil',
			fullName: user.fullName || user.username,
			group: user.group,
			entites: entRows.map(r => r.nom_court),
			reservationsEnCours: resRes?.n || 0,
			prelevementsEnCours: resPrelEnCours?.n || 0,
			prelevementsEnRetard: resPrelRetard?.n || 0,
			voirDoc: userPerms?.voir_doc || 0,
			ajoutDoc: userPerms?.ajout_doc || 0,
			supprDoc: userPerms?.suppr_doc || 0
		})
	} catch (err) { next(err) }
})

app.use('/entities', entitiesRouter)
app.use('/', archivisteDossiersRouter)
app.use('/', archivisteCommunicationRouter)
app.use('/archiviste', archivisteRouter)
app.use('/users', usersRouter)
app.use('/classes', classesRouter)
app.use('/depots', depotsRouter)
app.use('/salles', sallesRouter)
// app.use('/', indexDocsRouter)
app.use('/', historyRouter)
app.use('/correspondant', correspondantRouter)
app.use('/responsable', responsableRouter)
app.use('/', archivisteExportRouter)
app.use('/', adminImportRouter)
app.use('/api', apiRouter)
app.use('/pieces', piecesRouter)
app.use('/', adminBackupRouter)

// 404
app.use((req, res) => {
	res.status(404).render('index', { title: 'Non trouvé', stats: { entites: 0 } })
})

// Error
app.use((err, req, res, next) => {
	// eslint-disable-next-line no-console
	console.error(err)
	res.status(500).send('Erreur serveur')
})

const port = process.env.PORT || 3000

initializeSchemaIfNeeded()
	.then(() => {
		// eslint-disable-next-line no-console
		console.log('Database initialized')
	})
	.catch((err) => {
		// eslint-disable-next-line no-console
		console.error('DB init error (continuing without DB):', err?.message || err)
	})
	.finally(() => {
		app.listen(port, () => {
			// eslint-disable-next-line no-console
			console.log(`ARCHIPEL en cours d'exécution sur http://localhost:${port}`)
		})
	})


