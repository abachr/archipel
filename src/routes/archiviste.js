import express from 'express'
import { requireRole, requireAnyRole } from './_middleware.js'
import pool from '../db/pool.js'
import { writeLog } from './_logger.js'
import fs from 'fs'
import path from 'path'
import multer from 'multer'

const router = express.Router()

router.get('/', requireRole('Archiviste'), (req, res) => {
	res.redirect('/archiviste/dossiers')
})

router.get('/dossiers', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_dossiers', { title: 'Dossiers d\'archives' })
})

// Sommaire des dossiers
router.get('/sommaire', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const qId = req.query.id_dossier ? Number(req.query.id_dossier) : ''
    let dossier = null
    let docs = []
    let notFound = false
    if (qId) {
      const [dRows] = await pool.query('SELECT id_dossier, numero_uc, objet FROM dossiers WHERE id_dossier=?', [qId])
      if (!dRows.length) {
        notFound = true
      } else {
        dossier = dRows[0]
        const [rows] = await pool.query('SELECT id_document, intitule_document, fichier_associe FROM documents WHERE id_dossier=? ORDER BY id_document ASC', [qId])
        docs = rows
      }
    }
    res.render('archiviste_sommaire', { title: 'Sommaire des dossiers', qId, dossier, docs, notFound, errors: [] })
  } catch (err) { next(err) }
})

router.post('/sommaire/add', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const id = Number(req.body.id_dossier || 0)
    const intitule = String(req.body.intitule_document || '').trim()
    const fichier = String(req.body.fichier_associe || '').trim() || null
    if (!id || !intitule) return res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
    const [[exists]] = await pool.query('SELECT COUNT(*) AS n FROM dossiers WHERE id_dossier=?', [id])
    if (!exists || !exists.n) {
      return res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
    }
    await pool.query('INSERT INTO documents (id_dossier, intitule_document, fichier_associe) VALUES (?, ?, ?)', [id, intitule, fichier])
    res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
  } catch (err) { next(err) }
})

router.post('/sommaire/:docId/edit', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const docId = Number(req.params.docId)
    const id = Number(req.body.id_dossier || 0)
    const intitule = String(req.body.intitule_document || '').trim()
    const fichier = String(req.body.fichier_associe || '').trim() || null
    if (!docId || !id || !intitule) return res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
    await pool.query('UPDATE documents SET intitule_document=?, fichier_associe=? WHERE id_document=? AND id_dossier=?', [intitule, fichier, docId, id])
    res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
  } catch (err) { next(err) }
})

router.post('/sommaire/:docId/delete', requireRole('Archiviste'), async (req, res, next) => {
  try {
    const docId = Number(req.params.docId)
    const id = Number(req.body.id_dossier || 0)
    if (!docId || !id) return res.redirect('/archiviste/sommaire')
    await pool.query('DELETE FROM documents WHERE id_document=? AND id_dossier=?', [docId, id])
    res.redirect(`/archiviste/sommaire?id_dossier=${encodeURIComponent(id)}`)
  } catch (err) { next(err) }
})

router.get('/elimination', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_elimination', { title: 'Elimination' })
})

// Helper: ensure reservations/prelevements tables exist with required columns
async function ensureCommunicationTables () {
	await pool.query(`
		CREATE TABLE IF NOT EXISTS reservations (
			id_reservation INT AUTO_INCREMENT PRIMARY KEY,
			id_dossier INT NOT NULL,
			id_user INT NOT NULL,
			date_reservation DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			statut ENUM('en_cours','preleve') NOT NULL DEFAULT 'en_cours',
			commentaire VARCHAR(512) NULL,
			KEY idx_res_dossier (id_dossier), KEY idx_res_user (id_user)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`)
	await pool.query(`
		CREATE TABLE IF NOT EXISTS prelevements (
			id_prelevement INT AUTO_INCREMENT PRIMARY KEY,
			id_reservation INT NOT NULL,
			id_dossier INT NOT NULL,
			id_user INT NOT NULL,
			id_archiviste INT NOT NULL,
			date_prelevement DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			duree_prelevement INT NULL,
			date_reintegration DATE NULL,
			statut ENUM('en_cours','reintegre') NOT NULL DEFAULT 'en_cours',
			commentaire VARCHAR(512) NULL,
			KEY idx_pre_dossier (id_dossier), KEY idx_pre_user (id_user), KEY idx_pre_archiviste (id_archiviste)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`)
	
	// La colonne duree_prelevement existe déjà en base
	
  // La colonne id_archiviste existe déjà en base selon le cahier des charges
}

// Réservations (Archiviste) - afficher en_cours
router.get('/reservations', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const [rows] = await pool.query(`
			SELECT r.id_reservation, r.date_reservation, r.commentaire, r.statut,
			       r.id_user AS id_user,
			       d.id_dossier, d.numero_uc, d.objet,
			       e.nom_court AS entite,
			       u.username AS demandeur
			FROM reservations r
			JOIN dossiers d ON d.id_dossier=r.id_dossier
			JOIN entites e ON e.id_entite=d.id_entite
			JOIN users u ON u.id=r.id_user
			WHERE r.statut = 'en_cours'
			ORDER BY r.date_reservation DESC`)
		res.render('archiviste_communication', { 
			title: 'Réservations', 
			reservations: rows, 
			pagination: null,
			success: req.query.success,
			error: req.query.error
		})
	} catch (err) { next(err) }
})

// Prélever une réservation individuelle
router.post('/reservations/prelever-individuel', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const { id_reservation, id_dossier, id_user, duree } = req.body
		
		if (!id_reservation || !id_dossier || !id_user || !duree || duree <= 0) {
			return res.redirect('/archiviste/reservations?error=donnees_invalides')
		}
		
		const conn = await pool.getConnection()
		try {
			await conn.beginTransaction()
			
			// Vérifier que la réservation existe et peut être prélevée
			const [reservation] = await conn.query(
				`SELECT r.statut, d.date_communicabilite
				 FROM reservations r JOIN dossiers d ON d.id_dossier=r.id_dossier
				 WHERE r.id_reservation = ? AND r.statut = ?`,
				[id_reservation, 'en_cours']
			)
			
			if (!reservation.length) {
				await conn.rollback()
				return res.redirect('/archiviste/reservations?error=reservation_non_validee')
			}
			// Vérifier communicabilité avant prélèvement
			try {
				const dc = reservation[0].date_communicabilite ? new Date(reservation[0].date_communicabilite) : null
				if (!dc || dc.setHours(0,0,0,0) > (new Date()).setHours(0,0,0,0)) {
					await conn.rollback()
					return res.redirect('/archiviste/reservations?error=non_communicable')
				}
			} catch (_) {
				await conn.rollback()
				return res.redirect('/archiviste/reservations?error=non_communicable')
			}
			
			// Insérer dans prelevements
			const [prelevementResult] = await conn.query(
				`INSERT INTO prelevements (id_reservation, id_dossier, id_user, id_archiviste, date_prelevement, duree_prelevement, statut)
				 VALUES (?, ?, ?, ?, NOW(), ?, 'en_cours')`,
				[id_reservation, id_dossier, id_user, req.session.user.id, duree ? parseInt(duree) : null]
			)
			
			await writeLog(req.originalUrl, req.session?.user?.username)
			
			// Marquer la réservation comme prélevée
			await conn.query(
				'UPDATE reservations SET statut = ? WHERE id_reservation = ?',
				['preleve', id_reservation]
			)
			
			await writeLog(req.originalUrl, req.session?.user?.username)
			
			// Mettre à jour le statut du dossier
			await conn.query(
				'UPDATE dossiers SET statut = ? WHERE id_dossier = ?',
				['PRE', id_dossier]
			)
			
			await conn.commit()
			res.redirect('/archiviste/reservations?success=prelevement_effectue')
		} catch (e) {
			try { await conn.rollback() } catch (_) {}
			throw e
		} finally {
			conn.release()
		}
	} catch (err) { next(err) }
})

// Prélever les réservations validées sélectionnées
router.post('/reservations/prelever', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		let ids = req.body.ids
		if (!ids) return res.redirect('/archiviste/reservations')
		if (!Array.isArray(ids)) ids = [ids]
		const sel = ids.map(x => Number(x)).filter(n => Number.isInteger(n) && n > 0)
		if (!sel.length) return res.redirect('/archiviste/reservations')
		const placeholders = sel.map(() => '?').join(',')
		const conn = await pool.getConnection()
		try {
			await conn.beginTransaction()
			// Insert into prelevements with mapping from reservations (only validated)
			const [prelevementsResult] = await conn.query(
				`INSERT INTO prelevements (id_reservation, id_dossier, id_user, date_prelevement, statut)
				 SELECT r.id_reservation, r.id_dossier, r.id_user, NOW(), 'en_cours'
				 FROM reservations r
				 JOIN dossiers d ON d.id_dossier=r.id_dossier
				 WHERE r.id_reservation IN (${placeholders}) AND r.statut='en_cours'
				 AND d.date_communicabilite IS NOT NULL AND d.date_communicabilite <= CURDATE()`,
				sel
			)
			
			// Log les prélèvements créés
			if (prelevementsResult.affectedRows > 0) {
				await writeLog(req.originalUrl, req.session?.user?.username)
			}
			// Mark reservations as preleve
			await conn.query(`UPDATE reservations SET statut='preleve' WHERE id_reservation IN (${placeholders}) AND statut='en_cours'`, sel)
			
			// Log les réservations modifiées
			await writeLog(req.originalUrl, req.session?.user?.username)
			// Update dossiers to PRE for those reservations
			await conn.query(
				`UPDATE dossiers d
				 JOIN (
				   SELECT DISTINCT r.id_dossier
				   FROM reservations r
				   WHERE r.id_reservation IN (${placeholders}) AND r.statut='preleve'
				 ) x ON x.id_dossier = d.id_dossier
				 SET d.statut='PRE'`,
				sel
			)
			await conn.commit()
		} catch (e) {
			try { await conn.rollback() } catch (_) {}
			throw e
		} finally {
			conn.release()
		}
		res.redirect('/archiviste/reservations')
	} catch (err) { next(err) }
})

router.get('/recherche', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif'), async (req, res, next) => {
	try {
		const user = req.session.user || {}
		const group = user.group
		const isArchiviste = Array.isArray(group) ? group.includes('Archiviste') : group === 'Archiviste'
		let entites = []
		if (isArchiviste) {
			// Archivistes : accès à toutes les entités
			const [rows] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
			entites = rows
		} else if (user.id) {
			// Autres utilisateurs (Correspondants, Responsables) : seulement leurs entités assignées
			const [rows] = await pool.query(
				`SELECT e.id_entite, e.nom_court
				 FROM entites e
				 JOIN user_entites ue ON ue.entite_id=e.id_entite
				 WHERE ue.user_id=?
				 ORDER BY e.nom_court ASC`,
				[user.id]
			)
			entites = rows
		}

		const q = {
			id_entite: req.query.id_entite ? String(req.query.id_entite) : '',
			id_classe: req.query.id_classe ? String(req.query.id_classe) : '',
			annee_debut: req.query.annee_debut ? Number(req.query.annee_debut) : '',
			annee_fin: req.query.annee_fin ? Number(req.query.annee_fin) : '',
			id_dossier: req.query.id_dossier ? Number(req.query.id_dossier) : '',
			numero_uc: req.query.numero_uc ? String(req.query.numero_uc).trim() : '',
			objet_q: req.query.objet_q ? String(req.query.objet_q).trim() : ''
		}

		let classes = []
		if (q.id_entite) {
			const [cls] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [q.id_entite])
			classes = cls
		}

		const hasFilters = Boolean(q.id_entite || q.id_classe || q.annee_debut || q.annee_fin || q.id_dossier || q.numero_uc || q.objet_q)
		let results = []
		if (hasFilters) {
			const where = []
			const params = []
			if (q.id_entite) { where.push('d.id_entite=?'); params.push(q.id_entite) }
			if (q.id_classe) { where.push('d.id_classe=?'); params.push(q.id_classe) }
			if (q.id_dossier) { where.push('d.id_dossier=?'); params.push(q.id_dossier) }
			if (q.numero_uc) { where.push('d.numero_uc=?'); params.push(q.numero_uc) }
			if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
			if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(q.annee_debut) }
			if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(q.annee_fin) }

			const sql = `
				SELECT d.*, e.nom_court AS entite, c.code_classe AS code_classe
				FROM dossiers d
				JOIN entites e ON e.id_entite=d.id_entite
				JOIN classes_dossiers c ON c.id_classe=d.id_classe
				${where.length ? ('WHERE ' + where.join(' AND ')) : ''}
				ORDER BY d.id_dossier DESC
			`
			const [rows] = await pool.query(sql, params)
			results = rows
		}

		// Journaliser seulement si une recherche a été effectuée (bouton Rechercher appuyé)
		if (hasFilters) {
			await writeLog(req.originalUrl, req.session?.user?.username)
		}
		
		res.render('archiviste_recherche', { 
			title: 'Recherche de dossiers', 
			entites, 
			classes, 
			q, 
			results, 
			user: req.session.user,
			searchBasePath: '/archiviste/recherche',
			exportPath: '/archiviste/recherche/export',
			classesPath: '/archiviste/recherche/classes',
			dossierDetailBasePath: '/archiviste/dossiers'
		})
	} catch (err) { next(err) }
})

router.get('/recherche/classes', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif'), async (req, res, next) => {
	try {
		const entiteId = req.query.id_entite ? String(req.query.id_entite) : ''
		console.log('Route /recherche/classes appelée avec entiteId:', entiteId)
		if (!entiteId) {
			console.log('Aucun entiteId fourni, retour d\'un tableau vide')
			return res.json([])
		}
		const [cls] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [entiteId])
		console.log('Classes trouvées:', cls)
		res.json(cls)
	} catch (err) { 
		console.error('Erreur dans /recherche/classes:', err)
		next(err) 
	}
})

// Export CSV des résultats de recherche
router.get('/recherche/export', requireAnyRole('Archiviste','Correspondant archives','Responsable administratif'), async (req, res, next) => {
	try {
		const user = req.session.user || {}
		const group = user.group
		const isArchiviste = Array.isArray(group) ? group.includes('Archiviste') : group === 'Archiviste'
		
		// Appliquer les mêmes filtres que la recherche
		const q = {
			id_entite: req.query.id_entite ? String(req.query.id_entite) : '',
			id_classe: req.query.id_classe ? String(req.query.id_classe) : '',
			annee_debut: req.query.annee_debut ? Number(req.query.annee_debut) : '',
			annee_fin: req.query.annee_fin ? Number(req.query.annee_fin) : '',
			id_dossier: req.query.id_dossier ? Number(req.query.id_dossier) : '',
			numero_uc: req.query.numero_uc ? String(req.query.numero_uc).trim() : '',
			objet_q: req.query.objet_q ? String(req.query.objet_q).trim() : ''
		}

		// Vérifier les permissions d'entité
		let entiteFilter = ''
		const entiteParams = []
		if (!isArchiviste && user.id) {
			// Non-archivistes : seulement leurs entités assignées
			entiteFilter = ' AND d.id_entite IN (SELECT entite_id FROM user_entites WHERE user_id = ?)'
			entiteParams.push(user.id)
		}

		const where = []
		const params = []
		if (q.id_entite) { where.push('d.id_entite=?'); params.push(q.id_entite) }
		if (q.id_classe) { where.push('d.id_classe=?'); params.push(q.id_classe) }
		if (q.id_dossier) { where.push('d.id_dossier=?'); params.push(q.id_dossier) }
		if (q.numero_uc) { where.push('d.numero_uc=?'); params.push(q.numero_uc) }
		if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
		if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(q.annee_debut) }
		if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(q.annee_fin) }

		const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : ''
		const finalWhere = whereSql + entiteFilter

		const [rows] = await pool.query(`
			SELECT d.id_dossier, d.numero_uc, d.objet, d.annee_debut, d.annee_fin, 
			       d.date_creation, d.date_communicabilite, d.date_elimination, 
			       d.statut, d.exemplaire, d.operateur_crea,
			       e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule
			FROM dossiers d
			JOIN entites e ON e.id_entite=d.id_entite
			JOIN classes_dossiers c ON c.id_classe=d.id_classe
			${finalWhere}
			ORDER BY d.id_dossier DESC
		`, [...params, ...entiteParams])

		// Fonction helper pour formater les valeurs CSV
		function toCsvValue(value) {
			if (value === null || typeof value === 'undefined') return ''
			const str = String(value)
			if (/[",\n\r]/.test(str)) {
				return '"' + str.replace(/"/g, '""') + '"'
			}
			return str
		}

		// Headers CSV
		const headers = [
			'id_dossier', 'numero_uc', 'objet', 'entite', 'code_classe', 'classe_intitule',
			'annee_debut', 'annee_fin', 'date_creation', 'date_communicabilite', 
			'date_elimination', 'statut', 'exemplaire', 'operateur_crea'
		]
		
		const lines = [headers.map(toCsvValue).join(',')]
		
		// Données
		for (const r of rows) {
			lines.push([
				toCsvValue(r.id_dossier),
				toCsvValue(r.numero_uc),
				toCsvValue(r.objet),
				toCsvValue(r.entite),
				toCsvValue(r.code_classe),
				toCsvValue(r.classe_intitule),
				toCsvValue(r.annee_debut),
				toCsvValue(r.annee_fin),
				toCsvValue(r.date_creation ? new Date(r.date_creation).toLocaleString('fr-FR') : ''),
				toCsvValue(r.date_communicabilite ? new Date(r.date_communicabilite).toLocaleDateString('fr-FR') : ''),
				toCsvValue(r.date_elimination ? new Date(r.date_elimination).toLocaleDateString('fr-FR') : ''),
				toCsvValue(r.statut),
				toCsvValue(r.exemplaire),
				toCsvValue(r.operateur_crea)
			].join(','))
		}

		const fileName = 'export_recherche.csv'
		res.setHeader('Content-Type', 'text/csv; charset=utf-8')
		res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
		return res.send(lines.join('\n'))
	} catch (err) { next(err) }
})

router.get('/communication', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_communication', { title: 'Communication' })
})

// Prélèvements - liste (statut en_cours)
router.get('/prelevements', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const [rows] = await pool.query(`
			SELECT p.id_prelevement, p.date_prelevement, p.duree_prelevement, p.statut, 
			       d.id_dossier, d.numero_uc, d.objet,
			       e.nom_court AS entite,
			       u.username AS demandeur,
			       a.username AS archiviste
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier=p.id_dossier
			JOIN entites e ON e.id_entite=d.id_entite
			JOIN users u ON u.id=p.id_user
			JOIN users a ON a.id=p.id_archiviste
			WHERE p.statut='en_cours'
			ORDER BY p.date_prelevement DESC`)
		
		// Calculer si chaque prélèvement est en retard
		const today = new Date()
		const prelevements = rows.map(p => {
			const datePrelevement = new Date(p.date_prelevement)
			const dateRetour = p.duree_prelevement ? 
				new Date(datePrelevement.getTime() + (p.duree_prelevement * 24 * 60 * 60 * 1000)) : 
				null
			const isRetard = dateRetour ? today > dateRetour : false
			
			return {
				...p,
				date_retour: dateRetour ? dateRetour.toISOString().split('T')[0] : null,
				is_retard: isRetard
			}
		})
		
		res.render('archiviste_prelevements', { 
			title: 'Prélèvements', 
			prelevements,
			success: req.query.success,
			error: req.query.error
		})
	} catch (err) { next(err) }
})

// Supprimer un prélèvement
router.post('/prelevements/:id/delete', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const id = Number(req.params.id)
		
		const conn = await pool.getConnection()
		try {
			await conn.beginTransaction()
			
			// Récupérer les infos du prélèvement
			const [prelevement] = await conn.query(
				'SELECT id_dossier, id_reservation FROM prelevements WHERE id_prelevement = ? AND statut = ?',
				[id, 'en_cours']
			)
			
			if (!prelevement.length) {
				await conn.rollback()
				return res.redirect('/archiviste/prelevements?error=prelevement_non_trouve')
			}
			
			const { id_dossier, id_reservation } = prelevement[0]
			
			// Supprimer le prélèvement
			await conn.query('DELETE FROM prelevements WHERE id_prelevement = ?', [id])
			
			await writeLog(req.originalUrl, req.session?.user?.username)
			
			// Remettre la réservation en "en_cours"
			await conn.query(
				'UPDATE reservations SET statut = ? WHERE id_reservation = ?',
				['en_cours', id_reservation]
			)
			
			await writeLog(req.originalUrl, req.session?.user?.username)
			
			// Remettre le dossier en "RES" (réservé)
			await conn.query(
				'UPDATE dossiers SET statut = ? WHERE id_dossier = ?',
				['RES', id_dossier]
			)
			
			await conn.commit()
			res.redirect('/archiviste/prelevements?success=prelevement_supprime')
		} catch (e) {
			try { await conn.rollback() } catch (_) {}
			throw e
		} finally {
			conn.release()
		}
	} catch (err) { next(err) }
})

// Réintégrer un prélèvement
router.post('/prelevements/:id/reintegrer', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const id = Number(req.params.id)
		
		const conn = await pool.getConnection()
		try {
			await conn.beginTransaction()
			
			// Récupérer les infos du prélèvement
			const [prelevement] = await conn.query(
				'SELECT id_dossier FROM prelevements WHERE id_prelevement = ? AND statut = ?',
				[id, 'en_cours']
			)
			
			if (!prelevement.length) {
				await conn.rollback()
				return res.redirect('/archiviste/prelevements?error=prelevement_non_trouve')
			}
			
			const { id_dossier } = prelevement[0]
			
			// Marquer le prélèvement comme réintégré
			await conn.query(
				'UPDATE prelevements SET statut = ?, date_reintegration = NOW() WHERE id_prelevement = ?',
				['reintegre', id]
			)
			
			await writeLog(req.originalUrl, req.session?.user?.username)
			
			// Remettre le dossier en "POS"
			await conn.query(
				'UPDATE dossiers SET statut = ? WHERE id_dossier = ?',
				['POS', id_dossier]
			)
			
			await conn.commit()
			res.redirect('/archiviste/prelevements?success=prelevement_reintegre')
		} catch (e) {
			try { await conn.rollback() } catch (_) {}
			throw e
		} finally {
			conn.release()
		}
	} catch (err) { next(err) }
})

// Prélèvement - détail
router.get('/prelevements/:id', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const id = Number(req.params.id)
		const [rows] = await pool.query(`
			SELECT p.*, d.id_dossier
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier=p.id_dossier
			WHERE p.id_prelevement=?`, [id])
		if (!rows.length) return res.sendStatus(404)
		const prel = rows[0]
		const today = new Date().toISOString().slice(0,10)
		res.render('archiviste_prelevement_detail', { title: 'Prélèvement', prel, today })
	} catch (err) { next(err) }
})

// Prélèvement - enregistrer réintégration
router.post('/prelevements/:id/reintegrer', requireRole('Archiviste'), async (req, res, next) => {
	try {
		await ensureCommunicationTables()
		const id = Number(req.params.id)
		const dateReint = String(req.body.date_reintegration || '').slice(0,10)
		await pool.query("UPDATE prelevements SET statut='reintegre', date_reintegration=? WHERE id_prelevement=? AND statut='en_cours'", [dateReint, id])
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/archiviste/prelevements')
	} catch (err) { next(err) }
})

router.get('/rapports', requireAnyRole('Archiviste', 'Administrateur'), (req, res) => {
	res.render('archiviste_rapports', { title: 'Indicateurs et statistiques' })
})

router.get('/rapports/occupation-salles', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		const sql = `
			SELECT 
				d.nom_depot,
				s.numero_salle,
				(s.nb_rangees * s.nb_travees * s.nb_tablettes * s.capacite_tablette) AS capacite_salle,
				COUNT(p.numero_uc) AS nombre_uc,
				ROUND((COUNT(p.numero_uc) / (s.nb_rangees * s.nb_travees * s.nb_tablettes * s.capacite_tablette)) * 100, 2) AS taux_occupation
			FROM salles s
			JOIN depots d ON d.id_depot = s.id_depot
			LEFT JOIN positions p ON p.id_salle = s.id_salle
			GROUP BY s.id_salle, d.nom_depot, s.numero_salle, s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette
			ORDER BY d.nom_depot, s.numero_salle
		`
		const [results] = await pool.query(sql)
		res.render('archiviste_occupation_salles', { title: 'Taux d\'occupation des salles d\'archives', results })
	} catch (err) { next(err) }
})

router.get('/rapports/distribution-entites', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		// Récupérer les paramètres de filtrage
		const { periode_debut, periode_fin, id_entite, id_classe } = req.query
		
		// Récupérer la liste des entités pour le filtre
		const [entites] = await pool.query('SELECT id_entite, nom_court, nom_long FROM entites ORDER BY nom_court ASC')
		
		// Récupérer les classes selon l'entité sélectionnée
		let classes = []
		if (id_entite) {
			const [cls] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [id_entite])
			classes = cls
		}
		
		// Construire la requête avec les filtres
		const where = []
		const params = []
		
		if (periode_debut) {
			where.push('d.annee_debut >= ?')
			params.push(periode_debut)
		}
		if (periode_fin) {
			where.push('d.annee_fin <= ?')
			params.push(periode_fin)
		}
		if (id_entite) {
			where.push('d.id_entite = ?')
			params.push(id_entite)
		}
		if (id_classe) {
			where.push('d.id_classe = ?')
			params.push(id_classe)
		}
		
		const sql = `
			SELECT 
				e.nom_court AS entite,
				e.nom_long AS entite_long,
				c.code_classe,
				c.intitule AS classe_intitule,
				COUNT(d.id_dossier) AS nombre_dossiers,
				MIN(d.annee_debut) AS annee_debut_min,
				MAX(d.annee_fin) AS annee_fin_max,
				COUNT(CASE WHEN d.statut = 'POS' THEN 1 END) AS dossiers_positionnes,
				COUNT(CASE WHEN d.statut = 'STO' THEN 1 END) AS dossiers_stockes,
				COUNT(CASE WHEN d.statut = 'ELI' THEN 1 END) AS dossiers_elimines
			FROM dossiers d
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN classes_dossiers c ON c.id_classe = d.id_classe
			${where.length ? 'WHERE ' + where.join(' AND ') : ''}
			GROUP BY e.id_entite, e.nom_court, e.nom_long, c.id_classe, c.code_classe, c.intitule
			ORDER BY e.nom_court, c.code_classe
		`
		
		const [results] = await pool.query(sql, params)
		
		res.render('archiviste_distribution_entites', { 
			title: 'Distribution des archives selon les entités', 
			entites,
			classes,
			results,
			filters: { periode_debut, periode_fin, id_entite, id_classe }
		})
	} catch (err) { next(err) }
})

router.get('/rapports/prelevements-mois', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		// Récupérer l'année sélectionnée
		const { annee } = req.query
		
		// Récupérer les années disponibles dans la table prelevements
		const [anneesRows] = await pool.query(`
			SELECT DISTINCT YEAR(date_prelevement) AS annee 
			FROM prelevements 
			WHERE date_prelevement IS NOT NULL 
			ORDER BY annee DESC
		`)
		const annees = anneesRows.map(row => row.annee)
		
		let results = []
		if (annee) {
			// Récupérer les données pour l'année sélectionnée
			const sql = `
				SELECT 
					MONTH(date_prelevement) AS mois,
					COUNT(*) AS nombre_prelevements
				FROM prelevements 
				WHERE YEAR(date_prelevement) = ?
				GROUP BY MONTH(date_prelevement)
				ORDER BY mois
			`
			const [prelevementsRows] = await pool.query(sql, [annee])
			
			// Créer un tableau pour les 12 mois
			const moisNoms = [
				'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
				'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
			]
			
			results = moisNoms.map((nom, index) => {
				const mois = index + 1
				const prelevement = prelevementsRows.find(p => p.mois === mois)
				return {
					mois: mois,
					nom: nom,
					nombre_prelevements: prelevement ? prelevement.nombre_prelevements : 0
				}
			})
		}
		
		
		res.render('archiviste_prelevements_mois', { 
			title: 'Prélèvements d\'archives par mois', 
			annees,
			annee_selectionnee: annee,
			results
		})
	} catch (err) { next(err) }
})

// Route pour le nombre de recherches par utilisateur
router.get('/rapports/recherches-utilisateur', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		// Récupérer le paramètre de filtre par groupe
		const { groupe } = req.query
		
		// Récupérer la liste des groupes pour le filtre
		const [groupes] = await pool.query(`
			SELECT DISTINCT ug.group_name 
			FROM user_groups ug
			ORDER BY ug.group_name ASC
		`)
		
		// Construire la requête avec filtre optionnel
		let sql = `
			SELECT 
				u.username,
				u.full_name,
				ug.group_name,
				COUNT(l.id_log) as nombre_recherches
			FROM users u
			LEFT JOIN user_groups ug ON u.id = ug.user_id
			LEFT JOIN logs l ON u.username = l.operateur 
				AND l.url LIKE '%/recherche?%'
		`
		
		const params = []
		const where = []
		
		if (groupe) {
			where.push('ug.group_name = ?')
			params.push(groupe)
		}
		
		if (where.length > 0) {
			sql += ' WHERE ' + where.join(' AND ')
		}
		
		sql += `
			GROUP BY u.id, u.username, u.full_name, ug.group_name
			HAVING nombre_recherches > 0
			ORDER BY nombre_recherches DESC, u.username ASC
		`
		
		console.log('=== DEBUG RECHERCHES UTILISATEUR ===')
		console.log('SQL:', sql)
		console.log('Params:', params)
		
		// Debug: vérifier les données dans user_groups
		const [userGroupsDebug] = await pool.query('SELECT * FROM user_groups LIMIT 5')
		console.log('User groups debug:', userGroupsDebug)
		
		// Debug: vérifier les logs de recherche
		const [logsDebug] = await pool.query('SELECT * FROM logs WHERE url LIKE "%/recherche?%" LIMIT 5')
		console.log('Logs recherche debug:', logsDebug)
		
		const [results] = await pool.query(sql, params)
		console.log('Results count:', results.length)
		console.log('Results:', results)
		
		res.render('archiviste_recherches_utilisateur', { 
			title: 'Nombre de recherches par utilisateur', 
			groupes,
			groupe_selectionne: groupe,
			results
		})
	} catch (err) { next(err) }
})

router.get('/import', requireAnyRole('Archiviste', 'Correspondant archives', 'Responsable administratif'), (req, res) => {
	res.render('archiviste_import_main', { title: 'Importation des données' })
})

router.get('/import/dossiers', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_import_dossiers', { title: 'Importation d\'un lot de dossiers d\'archives' })
})

// Upload CSV config
const importDir = 'C:/archipel/import'
try { if (!fs.existsSync(importDir)) fs.mkdirSync(importDir, { recursive: true }) } catch (_) {}
const uploadCsv = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, importDir),
    filename: (req, file, cb) => cb(null, Date.now() + '_' + file.originalname)
  }),
  fileFilter: (req, file, cb) => {
    const ok = /csv$/i.test(file.originalname) || (file.mimetype && file.mimetype.includes('csv'))
    cb(ok ? null : new Error('Fichier non CSV'), ok)
  },
  limits: { fileSize: 20 * 1024 * 1024 }
})

function parseCsv(content) {
  const text = content.replace(/\uFEFF/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const firstLine = text.split('\n')[0] || ''
  // Détecter le séparateur: privilégier ';' si plus présent
  const sep = (firstLine.split(';').length - 1) > (firstLine.split(',').length - 1) ? ';' : ','
  const lines = text.split('\n').filter(l => l.trim().length)
  if (!lines.length) return { headers: [], rows: [] }
  const parseLine = (line) => {
    const out = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++ } else { inQuotes = !inQuotes }
      } else if (ch === sep && !inQuotes) { out.push(cur); cur = '' } else { cur += ch }
    }
    out.push(cur)
    return out.map(s => s.trim())
  }
  const headers = parseLine(lines[0]).map(h => h.toLowerCase())
  const rows = lines.slice(1).map(parseLine)
  return { headers, rows }
}

router.post('/import/dossiers', requireRole('Archiviste'), uploadCsv.single('csv_file'), async (req, res, next) => {
	try {
		if (!req.file) {
			return res.render('archiviste_import_dossiers', { 
				title: 'Importation d\'un lot de dossiers d\'archives', 
				error: 'Aucun fichier reçu'
			})
		}
		// Lire le fichier brut puis tenter UTF-8, sinon fallback latin1 (et windows-1256 si possible)
		const raw = fs.readFileSync(req.file.path)
		let content = raw.toString('utf8')
		// Si présence de � (U+FFFD) en quantité, essayer d'autres décodages
		const replacementCount = (content.match(/�/g) || []).length
		if (replacementCount > 0) {
			// Essayer latin1
			const latin1 = Buffer.from(raw).toString('latin1')
			const latin1Bad = (latin1.match(/�/g) || []).length
			if (latin1Bad < replacementCount) {
				content = latin1
			} else {
				// Essayer windows-1256 (arabe) avec TextDecoder si disponible
				try {
					// @ts-ignore
					const td = new TextDecoder('windows-1256')
					// @ts-ignore
					const win1256 = td.decode(raw)
					const win1256Bad = (win1256.match(/�/g) || []).length
					if (win1256Bad < replacementCount) content = win1256
				} catch (_) {}
			}
		}
		const { headers, rows } = parseCsv(content)
		const normalize = (h) => h
			.replace('année', 'annee')
			.replace(/\s+/g, '_')
		const idx = {}
		;['numero_uc','objet','id_entite','id_classe','annee_debut','annee_fin','date_communicabilite','exemplaire']
			.forEach(key => {
				let i = headers.findIndex(h => normalize(h) === key)
				if (i < 0 && key === 'annee_debut') i = headers.findIndex(h => normalize(h) === 'année_debut')
				if (i < 0 && key === 'annee_fin') i = headers.findIndex(h => normalize(h) === 'année_fin')
				idx[key] = i
			})
		const required = ['numero_uc','objet','id_entite','id_classe']
		const missing = required.filter(k => idx[k] < 0)
		if (missing.length) {
			return res.render('archiviste_import_dossiers', { 
				title: 'Importation d\'un lot de dossiers d\'archives', 
				error: 'Colonnes manquantes: ' + missing.join(', ')
			})
		}

		// Précharger les identifiants existants pour valider les références
		const [entRows] = await pool.query('SELECT id_entite FROM entites')
		const validEntites = new Set(entRows.map(r => r.id_entite))
		const [clsRows] = await pool.query('SELECT id_classe, duree_conservation FROM classes_dossiers')
		const validClasses = new Set(clsRows.map(r => r.id_classe))
		const classDurations = new Map(clsRows.map(r => [r.id_classe, r.duree_conservation]))

		let inserted = 0
		let skipped = 0
		const skippedDetails = []
		const conn = await pool.getConnection()
		try {
			await conn.beginTransaction()
			for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
				const r = rows[rowIndex]
				if (!r || !r.length) continue
				const numeroUc = (r[idx.numero_uc] || '').trim()
				const objet = (r[idx.objet] || '').trim()
				const idEntite = Number(r[idx.id_entite] || 0)
				const idClasse = Number(r[idx.id_classe] || 0)
				const anneeDebutRaw = idx.annee_debut >= 0 ? (r[idx.annee_debut] || '').trim() : ''
				const anneeDebut = anneeDebutRaw ? Number(anneeDebutRaw) : null
				const anneeFinRaw = idx.annee_fin >= 0 ? (r[idx.annee_fin] || '').trim() : ''
				const anneeFin = anneeFinRaw ? Number(anneeFinRaw) : null
				const dateCommRaw = idx.date_communicabilite >= 0 ? String((r[idx.date_communicabilite] || '').trim()) : ''
				const dateComm = dateCommRaw ? dateCommRaw.slice(0,10) : null
				// Calculer date_elimination = (annee_fin + duree_conservation + 1)-12-31
				let dateElimination = null
				if (anneeFin !== null) {
					const duree = classDurations.get(idClasse)
					const dureeNum = (duree === 0 || duree) ? Number(duree) : NaN
					if (!Number.isNaN(dureeNum)) {
						const elimYear = Number(anneeFin) + dureeNum + 1
						if (Number.isFinite(elimYear)) {
							dateElimination = String(elimYear) + '-12-31'
						}
					}
				}
        const exemplaireRaw = idx.exemplaire >= 0 ? (r[idx.exemplaire] || '').trim() : null
        const exemplaire = exemplaireRaw ? exemplaireRaw.toUpperCase() : null
				if (!numeroUc || !objet || !idEntite || !idClasse) {
					const missingFields = []
					if (!numeroUc) missingFields.push('numero_uc')
					if (!objet) missingFields.push('objet')
					if (!idEntite) missingFields.push('id_entite')
					if (!idClasse) missingFields.push('id_classe')
					skipped++
					skippedDetails.push({ line: rowIndex + 2, reason: 'Champs obligatoires manquants: ' + missingFields.join(', ') })
					continue
				}
				// Vérifier l'existence des clés étrangères id_entite et id_classe
				if (!validEntites.has(idEntite) || !validClasses.has(idClasse)) {
					const reasons = []
					if (!validEntites.has(idEntite)) reasons.push('id_entite inconnu: ' + idEntite)
					if (!validClasses.has(idClasse)) reasons.push('id_classe inconnu: ' + idClasse)
					skipped++
					skippedDetails.push({ line: rowIndex + 2, reason: reasons.join('; ') })
					continue
				}
				try {
					await conn.query(
						`INSERT INTO dossiers (numero_uc, objet, id_entite, id_classe, annee_debut, annee_fin, date_communicabilite, date_elimination, exemplaire, statut, operateur_crea)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'VER', ?)`,
						[numeroUc, objet, idEntite, idClasse, anneeDebut, anneeFin, dateComm, dateElimination, exemplaire, req.session?.user?.username || null]
					)
					inserted++
				} catch (e) {
					skipped++
					skippedDetails.push({ line: rowIndex + 2, reason: 'Erreur SQL: ' + (e.code || e.message) })
					continue
				}
			}
			await writeLog(req.originalUrl, req.session?.user?.username)
			await conn.commit()
		} catch (e) {
			try { await conn.rollback() } catch(_) {}
			throw e
		} finally { conn.release() }

		try { fs.unlinkSync(req.file.path) } catch (_) {}

		return res.render('archiviste_import_dossiers', { 
		  title: 'Importation d\'un lot de dossiers d\'archives', 
		  success: inserted + ' dossier(s) importé(s). ' + (skipped ? (skipped + ' ligne(s) ignorée(s).') : ''),
		  skippedDetails
		})
	} catch (err) { next(err) }
})

router.get('/import/documents', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_import_documents', { title: 'Importation d\'un lot de documents de dossiers' })
})

router.post('/import/documents', requireRole('Archiviste'), (req, res) => {
	// Placeholder: traitement du fichier à implémenter
	res.render('archiviste_import_documents', { 
		title: 'Importation d\'un lot de documents de dossiers', 
		success: 'Import en cours de développement...' 
	})
})

router.get('/import/positions', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_import_positions', { title: 'Importation de positions d\'un lot d\'unités de conditionnement' })
})

router.post('/import/positions', requireRole('Archiviste'), (req, res) => {
	// Placeholder: traitement du fichier à implémenter
	res.render('archiviste_import_positions', { 
		title: 'Importation de positions d\'un lot d\'unités de conditionnement', 
		success: 'Import en cours de développement...' 
	})
})

router.get('/import-export', requireRole('Archiviste'), (req, res) => {
	res.render('archiviste_import_export', { title: 'Import / Export' })
})

// Liste des éliminations - affiche directement les dossiers éligibles
router.get('/elimination/liste', requireRole('Archiviste'), async (req, res, next) => {
	try {
		// Récupérer directement les dossiers éligibles à l'élimination
		const [rows] = await pool.query(`
			SELECT d.id_dossier, d.numero_uc, d.objet, d.annee_debut, d.annee_fin,
			       d.date_creation, d.date_communicabilite, d.date_elimination, d.statut,
			       d.exemplaire, d.operateur_crea,
			       en.nom_court AS entite, c.code_classe AS classe, c.intitule AS classe_intitule,
			       DATE_FORMAT(d.date_elimination, '%Y-%m-%d') AS date_elimination_fmt
			FROM dossiers d
			JOIN entites en ON en.id_entite = d.id_entite
			JOIN classes_dossiers c ON c.id_classe = d.id_classe
			WHERE c.sort_final = 'E' 
			  AND d.date_elimination IS NOT NULL 
			  AND d.date_elimination < CURDATE() 
			  AND d.statut = 'POS'
			ORDER BY d.date_elimination ASC, d.id_dossier ASC`)
		
		res.render('archiviste_elimination', { 
			title: 'Liste des éliminations', 
			eliminations: rows,
			total: rows.length,
			success: req.query.success,
			error: req.query.error,
			count: req.query.count
		})
	} catch (err) { next(err) }
})

// Éliminer les dossiers sélectionnés
router.post('/elimination/eliminer', requireRole('Archiviste'), async (req, res, next) => {
	try {
		console.log('Route POST /elimination/eliminer appelée');
		console.log('Body:', req.body);
		
		const dossierIds = req.body.dossier_ids;
		console.log('Dossier IDs reçus:', dossierIds);
		
		if (!dossierIds || (Array.isArray(dossierIds) && dossierIds.length === 0)) {
			console.log('Aucun dossier sélectionné');
			return res.redirect('/archiviste/elimination/liste?error=no_selection');
		}
		
		// S'assurer que dossierIds est un tableau
		const ids = Array.isArray(dossierIds) ? dossierIds : [dossierIds];
		const validIds = ids.map(id => Number(id)).filter(id => Number.isInteger(id) && id > 0);
		
		if (validIds.length === 0) {
			return res.redirect('/archiviste/elimination/liste?error=invalid_ids');
		}
		
		const conn = await pool.getConnection();
		try {
			await conn.beginTransaction();
			
			// Vérifier que les dossiers sont toujours éligibles à l'élimination
			const placeholders = validIds.map(() => '?').join(',');
			const [eligibleDossiers] = await conn.query(`
				SELECT d.id_dossier, d.numero_uc
				FROM dossiers d
				JOIN classes_dossiers c ON c.id_classe = d.id_classe
				WHERE d.id_dossier IN (${placeholders})
				  AND c.sort_final = 'E' 
				  AND d.date_elimination IS NOT NULL 
				  AND d.date_elimination < CURDATE() 
				  AND d.statut = 'POS'
			`, validIds);
			
			if (eligibleDossiers.length !== validIds.length) {
				await conn.rollback();
				return res.redirect('/archiviste/elimination/liste?error=not_eligible');
			}
			
			// Mettre à jour le statut et l'opérateur d'élimination
			await conn.query(`
				UPDATE dossiers 
				SET statut = 'ELI', operateur_eli = ?
				WHERE id_dossier IN (${placeholders})
			`, [req.session.user.id, ...validIds]);
			
			await conn.commit();
			res.redirect('/archiviste/elimination/liste?success=eliminated&count=' + validIds.length);
		} catch (err) {
			await conn.rollback();
			throw err;
		} finally {
			conn.release();
		}
	} catch (err) { 
		next(err) 
	}
})

router.get('/positionnement', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
		
		const selectedDepotId = req.query.id_depot ? Number(req.query.id_depot) : null
		const selectedSalleId = req.query.id_salle ? Number(req.query.id_salle) : null
		
		let selectedDepot = null
		let salles = []
		let selectedSalle = null
		
		if (selectedDepotId) {
			const [depotRows] = await pool.query('SELECT id_depot, nom_depot FROM depots WHERE id_depot=?', [selectedDepotId])
			selectedDepot = depotRows[0] || null
			
			if (selectedDepot) {
				const [salleRows] = await pool.query('SELECT id_salle, numero_salle, nb_rangees, nb_travees, nb_tablettes, capacite_tablette FROM salles WHERE id_depot=? ORDER BY numero_salle ASC', [selectedDepotId])
				salles = salleRows
				
				if (selectedSalleId) {
					selectedSalle = salleRows.find(s => s.id_salle === selectedSalleId) || null
				}
			}
		}
		
		res.render('archiviste_positionnement', { 
			title: 'Positionnement des UC', 
			depots, 
			selectedDepot, 
			salles, 
			selectedSalle, 
			occupancy: null 
		})
	} catch (err) { next(err) }
})

router.get('/positionnement/salles', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const idDepot = Number(req.query.id_depot)
		if (!idDepot) return res.json([])
		const [salles] = await pool.query('SELECT id_salle, numero_salle FROM salles WHERE id_depot=? ORDER BY numero_salle ASC', [idDepot])
		res.json(salles)
	} catch (err) { next(err) }
})

router.get('/positionnement/occupancy', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const idSalle = Number(req.query.id_salle)
		if (!idSalle) return res.json({})
		const [salleRows] = await pool.query('SELECT s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette FROM salles s WHERE s.id_salle=?', [idSalle])
		if (!salleRows[0]) return res.json({})
		const meta = salleRows[0]
		const [rows] = await pool.query(`
			SELECT rangee, travee, tablette, COUNT(*) AS used
			FROM positions
			WHERE id_salle=?
			GROUP BY rangee, travee, tablette`, [idSalle])
		res.json({ meta, occupancy: rows })
	} catch (err) { next(err) }
})

router.post('/positionnement/positionner', requireRole('Archiviste'), async (req, res, next) => {
	try {
		const numeroUc = String(req.body.numero_uc || '').trim()
		const idSalle = Number(req.body.id_salle)
		const rangee = Number(req.body.rangee)
		const travee = Number(req.body.travee)
		const tablette = Number(req.body.tablette)
		const action = req.body.action // 'update' ou 'keep'
		
		if (!numeroUc || !idSalle || !rangee || !travee || !tablette) {
			return res.status(400).send('Paramètres manquants')
		}
		
		// Vérifier si l'UC existe déjà
		const [existingPos] = await pool.query('SELECT id_salle, rangee, travee, tablette FROM positions WHERE numero_uc=?', [numeroUc])
		
		if (existingPos.length > 0 && !action) {
			// UC déjà positionnée, afficher le message de confirmation
			const existing = existingPos[0]
			const [salleRows] = await pool.query('SELECT s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette, s.numero_salle, d.nom_depot FROM salles s JOIN depots d ON d.id_depot=s.id_depot WHERE s.id_salle=?', [existing.id_salle])
			const salle = salleRows[0]
			
			// Récupérer les infos de la nouvelle salle
			const [newSalleRows] = await pool.query('SELECT s.nb_rangees, s.nb_travees, s.nb_tablettes, s.capacite_tablette, s.numero_salle, d.nom_depot FROM salles s JOIN depots d ON d.id_depot=s.id_depot WHERE s.id_salle=?', [idSalle])
			const newSalle = newSalleRows[0]
			
			return res.render('archiviste_positionnement_conflict', {
				title: 'UC déjà positionnée',
				numeroUc,
				existingPosition: existing,
				salle,
				newPosition: { id_salle: idSalle, rangee, travee, tablette },
				newSalle,
				depots: await getDepots(),
				salles: await getSallesByDepot(idSalle),
				selectedSalle: await getSalleById(idSalle)
			})
		}
		
		// Si action = 'keep', ne rien faire
		if (action === 'keep') {
			// Récupérer l'id_depot de la salle pour conserver la sélection
			const [depotRows] = await pool.query('SELECT id_depot FROM salles WHERE id_salle=?', [idSalle])
			const idDepot = depotRows[0]?.id_depot
			
			// Rediriger en conservant les paramètres de sélection
			const redirectUrl = idDepot ? 
				`/archiviste/positionnement?id_depot=${idDepot}&id_salle=${idSalle}` : 
				'/archiviste/positionnement'
			return res.redirect(redirectUrl)
		}
		
		// Capacity check
		const [salleRows] = await pool.query('SELECT nb_rangees, nb_travees, nb_tablettes, capacite_tablette FROM salles WHERE id_salle=?', [idSalle])
		if (!salleRows[0]) return res.status(400).send('Salle invalide')
		const salle = salleRows[0]
		if (rangee < 1 || rangee > salle.nb_rangees || travee < 1 || travee > salle.nb_travees || tablette < 1 || tablette > salle.nb_tablettes) {
			return res.status(400).send('Position hors limites')
		}
		
		// Vérifier la capacité seulement si on change de position
		if (!existingPos.length || existingPos[0].id_salle !== idSalle || existingPos[0].rangee !== rangee || existingPos[0].travee !== travee || existingPos[0].tablette !== tablette) {
			const [[{ used }]] = await pool.query('SELECT COUNT(*) AS used FROM positions WHERE id_salle=? AND rangee=? AND travee=? AND tablette=?', [idSalle, rangee, travee, tablette])
			if (used >= salle.capacite_tablette) return res.status(400).send('Tablette pleine')
		}
		
		// S'assurer qu'une UC n'existe qu'une seule fois dans la table positions
		// Supprimer d'abord l'ancienne position si elle existe (même si c'est la même position)
		await pool.query('DELETE FROM positions WHERE numero_uc=?', [numeroUc])
		
		// Insérer la nouvelle position (garantit l'unicité)
		const [result] = await pool.query(`INSERT INTO positions (numero_uc, id_salle, rangee, travee, tablette)
			VALUES (?, ?, ?, ?, ?)`,
			[numeroUc, idSalle, rangee, travee, tablette])
		
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		// Update dossiers having same numero_uc to POS if not already
		await pool.query("UPDATE dossiers SET statut='POS' WHERE numero_uc=? AND statut<>'POS'", [numeroUc])
		
		// Récupérer l'id_depot de la salle pour conserver la sélection
		const [depotRows] = await pool.query('SELECT id_depot FROM salles WHERE id_salle=?', [idSalle])
		const idDepot = depotRows[0]?.id_depot
		
		// Rediriger en conservant les paramètres de sélection
		const redirectUrl = idDepot ? 
			`/archiviste/positionnement?id_depot=${idDepot}&id_salle=${idSalle}` : 
			'/archiviste/positionnement'
		res.redirect(redirectUrl)
	} catch (err) { next(err) }
})

// Helper functions
async function getDepots() {
	const [depots] = await pool.query('SELECT id_depot, nom_depot FROM depots ORDER BY nom_depot ASC')
	return depots
}

async function getSallesByDepot(idDepot) {
	const [salles] = await pool.query('SELECT id_salle, numero_salle, nb_rangees, nb_travees, nb_tablettes, capacite_tablette FROM salles WHERE id_depot=? ORDER BY numero_salle ASC', [idDepot])
	return salles
}

// Route pour les recherches globales 12 derniers mois
router.get('/rapports/recherches-globales', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		// Récupérer les données de recherches des 12 derniers mois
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

		const stats = {
			recherches_12_mois: recherches12Mois
		}

		res.render('archiviste_recherches_globales', { 
			title: 'Recherches globales 12 derniers mois', 
			stats 
		})
	} catch (err) {
		next(err)
	}
})

// Route pour le diagramme des dossiers par entités
router.get('/rapports/dossiers-entites', requireAnyRole('Archiviste', 'Administrateur'), async (req, res, next) => {
	try {
		// Récupérer les données des dossiers par entités
		const [dossiersParEntites] = await pool.query(`
			SELECT 
				e.nom_court,
				COUNT(d.id_dossier) as nb_dossiers
			FROM entites e
			LEFT JOIN classes_dossiers c ON c.id_entite = e.id_entite
			LEFT JOIN dossiers d ON d.id_classe = c.id_classe
			GROUP BY e.id_entite, e.nom_court
			HAVING nb_dossiers > 0
			ORDER BY nb_dossiers DESC, e.nom_court ASC
		`)

		const stats = {
			dossiers_par_entites: dossiersParEntites
		}

		res.render('archiviste_dossiers_entites', { 
			title: 'Diagramme : dossiers par entités', 
			stats 
		})
	} catch (err) {
		next(err)
	}
})

async function getSalleById(idSalle) {
	const [salles] = await pool.query('SELECT id_salle, numero_salle, nb_rangees, nb_travees, nb_tablettes, capacite_tablette FROM salles WHERE id_salle=?', [idSalle])
	return salles[0] || null
}

export default router


