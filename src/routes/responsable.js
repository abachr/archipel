import express from 'express'
import { requireRole } from './_middleware.js'
import pool from '../db/pool.js'
import { writeLog } from './_logger.js'
import path from 'path'
const router = express.Router()
// Profil Responsable
router.get('/profil', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')

    // Entités du responsable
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

// router already declared above
// Recherche dédiée Responsable (même UI, limites d'entités)
router.get('/recherche', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user || {}
    if (!user?.id) return res.redirect('/login')

    const [ent] = await pool.query(
      `SELECT e.id_entite, e.nom_court
       FROM entites e JOIN user_entites ue ON ue.entite_id=e.id_entite
       WHERE ue.user_id=? ORDER BY e.nom_court ASC`, [user.id])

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
      where.push('EXISTS (SELECT 1 FROM user_entites ue WHERE ue.entite_id=d.id_entite AND ue.user_id=?)')
      params.push(user.id)

      const sql = `
        SELECT d.*, e.nom_court AS entite, c.code_classe AS code_classe
        FROM dossiers d
        JOIN entites e ON e.id_entite=d.id_entite
        JOIN classes_dossiers c ON c.id_classe=d.id_classe
        ${where.length ? ('WHERE ' + where.join(' AND ')) : ''}
        ORDER BY d.id_dossier DESC`
      const [rows] = await pool.query(sql, params)
      results = rows
    }

    if (hasFilters) await writeLog(req.originalUrl, req.session?.user?.username)
    
    // Sauvegarder les paramètres de recherche dans la session pour le bouton "Retour à la liste"
    if (hasFilters) {
      req.session.lastSearchParams = q
    }
    
    res.render('archiviste_recherche', { 
      title: 'Recherche de dossiers', 
      entites: ent, 
      classes, 
      q, 
      results, 
      user: req.session.user,
      searchBasePath: '/responsable/recherche',
      exportPath: '/archiviste/recherche/export',
      classesPath: '/archiviste/recherche/classes',
      dossierDetailBasePath: '/responsable/dossiers'
    })
  } catch (err) { next(err) }
})
// Créer des réservations depuis la recherche (mêmes règles que Correspondant)
router.post('/reservations/create-from-search', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')

    let dossierIds = req.body.dossier_ids
    const commentaire = req.body.commentaire || 'Réservation depuis la recherche (Responsable)'

    if (typeof dossierIds === 'string') dossierIds = [dossierIds]
    if (Array.isArray(dossierIds)) dossierIds = dossierIds.filter(id => id && id.trim() !== '')
    if (!dossierIds || !Array.isArray(dossierIds) || dossierIds.length === 0) {
      return res.status(400).render('archiviste_recherche', { 
        title: 'Recherche de dossiers', 
        error: 'Aucun dossier sélectionné',
        user: req.session.user 
      })
    }

    // Vérifier statut POS et appartenance aux entités du responsable
    const [dossiers] = await pool.query(`
      SELECT d.id_dossier, d.statut, d.date_communicabilite
      FROM dossiers d
      JOIN user_entites ue ON ue.entite_id=d.id_entite AND ue.user_id=?
      WHERE d.id_dossier IN (${dossierIds.map(()=>'?').join(',')})
    `, [user.id, ...dossierIds])

    if (dossiers.length !== dossierIds.length) {
      return res.status(403).render('archiviste_recherche', { 
        title: 'Recherche de dossiers', 
        error: 'Certains dossiers ne vous sont pas accessibles',
        user: req.session.user 
      })
    }

    const nonPosDossiers = dossiers.filter(d => d.statut !== 'POS')
    if (nonPosDossiers.length > 0) {
      return res.status(400).render('archiviste_recherche', { 
        title: 'Recherche de dossiers', 
        error: `Certains dossiers ne sont pas positionnés (statut POS requis): ${nonPosDossiers.map(d => d.id_dossier).join(', ')}`,
        user: req.session.user 
      })
    }

    // Vérifier la communicabilité: autoriser uniquement si date_communicabilite <= aujourd'hui
    const ajd = new Date(); ajd.setHours(0,0,0,0)
    const nonCommunicables = dossiers.filter(d => {
      if (!d.date_communicabilite) return true
      try {
        const dc = new Date(d.date_communicabilite)
        dc.setHours(0,0,0,0)
        return dc.getTime() > ajd.getTime()
      } catch (_) { return true }
    })
    if (nonCommunicables.length > 0) {
      return res.status(400).render('archiviste_recherche', {
        title: 'Recherche de dossiers',
        error: `Certains dossiers ne sont pas communicables (date de communicabilité non atteinte): ${nonCommunicables.map(d => d.id_dossier).join(', ')}`,
        user: req.session.user
      })
    }

    const conn = await pool.getConnection()
    await conn.beginTransaction()
    try {
      for (const dossierId of dossierIds) {
        await conn.query(`
          INSERT INTO reservations (id_user, id_dossier, date_reservation, statut, commentaire)
          VALUES (?, ?, NOW(), 'en_cours', ?)
        `, [user.id, dossierId, commentaire])
        await conn.query(`UPDATE dossiers SET statut='RES' WHERE id_dossier=? AND statut='POS'`, [dossierId])
      }
      await conn.commit()
    } catch (e) {
      await conn.rollback()
      throw e
    } finally {
      conn.release()
    }

    await writeLog(req.originalUrl, req.session?.user?.username)
    res.redirect('/responsable/reservations')
  } catch (err) { next(err) }
})

async function ensureReservationsColumns () {
  // Ensure statut enum includes expected values
  await pool.query("ALTER TABLE reservations MODIFY COLUMN statut ENUM('en_cours','preleve') NOT NULL DEFAULT 'en_cours'")
}

// Liste des réservations en cours (Responsable administratif)
router.get('/reservations', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    await ensureReservationsColumns()
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const [rows] = await pool.query(`
      SELECT r.id_reservation, r.date_reservation, r.commentaire, r.statut,
             r.id_user,
             d.id_dossier, d.numero_uc, d.objet,
             e.nom_court AS entite,
             u.username AS demandeur
      FROM reservations r
      JOIN dossiers d ON d.id_dossier=r.id_dossier
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
      JOIN users u ON u.id=r.id_user
      WHERE r.statut='en_cours'
      ORDER BY r.date_reservation DESC`, [user.id])
    res.render('responsable_reservations', { title: 'Réservations', reservations: rows, nonce: res.locals.nonce })
  } catch (err) { next(err) }
})

// Liste des prélèvements des entités du Responsable
router.get('/prelevements', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const [rows] = await pool.query(`
      SELECT p.id_prelevement, p.date_prelevement, p.date_reintegration, p.statut,
             p.duree_prelevement,
             CASE WHEN p.statut='en_cours' AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE() THEN 1 ELSE 0 END AS est_retard,
             d.id_dossier, d.numero_uc, d.objet,
             e.nom_court AS entite,
             u.username AS demandeur
      FROM prelevements p
      JOIN dossiers d ON d.id_dossier=p.id_dossier
      JOIN entites e ON e.id_entite=d.id_entite
      JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
      JOIN users u ON u.id=p.id_user
      ORDER BY p.date_prelevement DESC, p.id_prelevement DESC`, [user.id])
    res.render('responsable_prelevements', { title: 'Prélèvements', prelevements: rows })
  } catch (err) { next(err) }
})

// Marquer comme prélevé
router.post('/reservations/annuler', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    const id = Number(req.body.id_reservation || 0)
    if (!id || !user?.id) return res.redirect('/responsable/reservations')
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const [rows] = await conn.query(
        "SELECT id_dossier FROM reservations WHERE id_reservation=? AND id_user=? AND statut='en_cours'",
        [id, user.id]
      )
      if (!rows.length) {
        await conn.rollback()
        conn.release()
        return res.redirect('/responsable/reservations')
      }
      const idDossier = rows[0].id_dossier
      await conn.query("DELETE FROM reservations WHERE id_reservation=? AND id_user=? AND statut='en_cours'", [id, user.id])
      const [[cnt]] = await conn.query(
        "SELECT COUNT(*) AS n FROM reservations WHERE id_dossier=? AND statut='en_cours'",
        [idDossier]
      )
      if (!cnt.n) {
        await conn.query("UPDATE dossiers SET statut='POS' WHERE id_dossier=? AND statut='RES'", [idDossier])
      }
      await conn.commit()
    } catch (e) {
      try { await conn.rollback() } catch(_) {}
      conn.release()
      throw e
    }
    await writeLog(req.originalUrl, req.session?.user?.username)
    return res.redirect('/responsable/reservations')
  } catch (err) { next(err) }
})

// Elimination list for Responsable: only dossiers of their entities, with confirm action
router.get('/elimination', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    // Check if list is open
    const [[param]] = await pool.query('SELECT liste_ouverte FROM param_eliminations WHERE id=1')
    const listeOuverte = (param && param.liste_ouverte === 'OUI')
    // Ensure column exists
    await pool.query("ALTER TABLE eliminations ADD COLUMN a_eliminer ENUM('OUI','NON') NOT NULL DEFAULT 'NON' AFTER date_selection").catch(()=>{})
    const [rows] = await pool.query(`
      SELECT e.id_elimination, d.id_dossier, d.numero_uc, d.objet,
             en.nom_court AS entite, c.code_classe AS classe,
             DATE_FORMAT(d.date_elimination, '%Y-%m-%d') AS date_elimination_fmt,
             e.a_eliminer
      FROM eliminations e
      JOIN dossiers d ON d.id_dossier=e.id_dossier
      JOIN entites en ON en.id_entite=d.id_entite
      JOIN classes_dossiers c ON c.id_classe=d.id_classe
      JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
      ORDER BY d.date_elimination ASC, d.id_dossier ASC`, [user.id])
    res.render('responsable_elimination.ejs', { title: 'Elimination', eliminations: rows, listeOuverte })
  } catch (err) { next(err) }
})

router.post('/elimination/confirmer', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    // Ensure list is open
    const [[param]] = await pool.query('SELECT liste_ouverte FROM param_eliminations WHERE id=1')
    if (!param || param.liste_ouverte !== 'OUI') return res.redirect('/responsable/elimination')
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const id = Number(req.body.id_elimination || 0)
    if (!id) return res.redirect('/responsable/elimination')
    // Only allow if this elimination belongs to one of the user's entities
    const [own] = await pool.query(`
      SELECT 1
      FROM eliminations e
      JOIN dossiers d ON d.id_dossier=e.id_dossier
      JOIN user_entites ue ON ue.entite_id=d.id_entite AND ue.user_id=?
      WHERE e.id_elimination=?
      LIMIT 1`, [user.id, id])
    if (!own.length) return res.redirect('/responsable/elimination')
    await pool.query("UPDATE eliminations SET a_eliminer='OUI' WHERE id_elimination=?", [id])
    res.redirect('/responsable/elimination')
  } catch (err) { next(err) }
})

router.post('/elimination/annuler', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    // Ensure list is open
    const [[param]] = await pool.query('SELECT liste_ouverte FROM param_eliminations WHERE id=1')
    if (!param || param.liste_ouverte !== 'OUI') return res.redirect('/responsable/elimination')
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const id = Number(req.body.id_elimination || 0)
    if (!id) return res.redirect('/responsable/elimination')
    const [own] = await pool.query(`
      SELECT 1
      FROM eliminations e
      JOIN dossiers d ON d.id_dossier=e.id_dossier
      JOIN user_entites ue ON ue.entite_id=d.id_entite AND ue.user_id=?
      WHERE e.id_elimination=?
      LIMIT 1`, [user.id, id])
    if (!own.length) return res.redirect('/responsable/elimination')
    await pool.query("UPDATE eliminations SET a_eliminer='NON' WHERE id_elimination=?", [id])
    res.redirect('/responsable/elimination')
  } catch (err) { next(err) }
})

// Route pour voir les dossiers (Responsable administratif)
router.get('/dossiers', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    
    const [rows] = await pool.query(`
      SELECT d.id_dossier, d.numero_uc, d.objet, d.statut,
             d.annee_debut, d.annee_fin, d.date_communicabilite, d.date_elimination,
             e.nom_court AS entite,
             c.code_classe AS classe, c.intitule AS classe_intitule
      FROM dossiers d
      JOIN entites e ON e.id_entite = d.id_entite
      JOIN classes_dossiers c ON c.id_classe = d.id_classe
      JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
      ORDER BY d.id_dossier DESC
      LIMIT 50`, [user.id])
    
    res.render('responsable_dossiers', { title: 'Dossiers', dossiers: rows })
  } catch (err) { next(err) }
})

// Route pour voir un dossier spécifique (Responsable administratif)
router.get('/dossiers/:id', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    const id = Number(req.params.id || 0)
    if (!user?.id || !id) return res.redirect('/responsable/dossiers')
    
    const [rows] = await pool.query(`
      SELECT d.*, e.nom_court AS entite, c.code_classe AS classe, c.intitule AS classe_intitule
      FROM dossiers d
      JOIN entites e ON e.id_entite = d.id_entite
      JOIN classes_dossiers c ON c.id_classe = d.id_classe
      JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
      WHERE d.id_dossier = ?`, [user.id, id])
    
    if (!rows.length) return res.redirect('/responsable/dossiers')
    
    const dossier = rows[0]
    
    // Récupérer les documents associés au dossier
    const [documents] = await pool.query(`
      SELECT id_document, intitule_document, fichier_associe, extension
      FROM documents 
      WHERE id_dossier = ?
      ORDER BY id_document DESC
    `, [id])
    
    // Récupérer les permissions de l'utilisateur
    const [[userPerms]] = await pool.query(
      `SELECT voir_doc, ajout_doc, suppr_doc FROM users WHERE id=?`,
      [user.id]
    )
    
    // Récupérer les paramètres de recherche depuis la session ou les query params
    const searchParams = req.session.lastSearchParams || {}
    const returnUrl = Object.keys(searchParams).length > 0 
      ? `/responsable/recherche?${new URLSearchParams(searchParams).toString()}`
      : '/responsable/dossiers'
    
    res.render('responsable_dossier_detail', { 
      title: `Dossier #${id}`, 
      dossier,
      documents,
      returnUrl,
      voirDoc: userPerms?.voir_doc || 0,
      ajoutDoc: userPerms?.ajout_doc || 0,
      supprDoc: userPerms?.suppr_doc || 0
    })
  } catch (err) { next(err) }
})

// Route pour voir les entités du responsable
router.get('/entites', requireRole('Responsable administratif'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		const [rows] = await pool.query(`
			SELECT e.id_entite, e.nom_court, e.nom_long, e.description
			FROM entites e
			JOIN user_entites ue ON ue.entite_id = e.id_entite
			WHERE ue.user_id = ?
			ORDER BY e.nom_court`, [user.id])
		
		res.render('responsable_entites', { title: 'Mes entités', entites: rows })
	} catch (err) { 
		console.error('Erreur dans /entites:', err)
		next(err) 
	}
})

// Route pour changer le mot de passe du responsable
router.get('/changer-mot-de-passe', requireRole('Responsable administratif'), async (req, res, next) => {
	res.render('responsable_changer_mot_de_passe', { title: 'Réinitialisation du mot de passe', showConfirmation: true })
})

router.post('/changer-mot-de-passe', requireRole('Responsable administratif'), async (req, res, next) => {
	try {
		// Afficher le message de confirmation que l'email a été envoyé
		res.render('responsable_changer_mot_de_passe', { 
			title: 'Réinitialisation du mot de passe', 
			success: 'Un mail a été envoyé à l\'administrateur pour réinitialiser votre mot de passe',
			showConfirmation: false
		})
	} catch (err) { next(err) }
})

// Route pour télécharger/visualiser un document
router.get('/documents/:id', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    const documentId = Number(req.params.id || 0)
    if (!user?.id || !documentId) return res.status(404).send('Document non trouvé')
    
    // Vérifier la permission voir_doc
    const [[userPerms]] = await pool.query(
      `SELECT voir_doc FROM users WHERE id=?`,
      [user.id]
    )
    if (!userPerms?.voir_doc) {
      return res.status(403).send('Accès refusé : permission de visualisation des documents requise')
    }
    
    // Vérifier que l'utilisateur a accès au dossier contenant ce document
    const [rows] = await pool.query(`
      SELECT d.fichier_associe, d.intitule_document, d.extension
      FROM documents d
      JOIN dossiers dos ON dos.id_dossier = d.id_dossier
      JOIN user_entites ue ON ue.entite_id = dos.id_entite AND ue.user_id = ?
      WHERE d.id_document = ?
    `, [user.id, documentId])
    
    if (!rows.length) return res.status(404).send('Document non trouvé')
    const document = rows[0]
    
    // Construire le nom de fichier : id_document.extension
    if (!document.extension) return res.status(404).send('Extension de fichier non trouvée')
    const fileName = `${documentId}.${document.extension}`
    const filePath = path.join('C:', 'archipel', 'documents', fileName)
    
    // Vérifier que le fichier existe
    const fs = await import('fs')
    if (!fs.existsSync(filePath)) {
      return res.status(404).send('Fichier non trouvé sur le serveur')
    }
    
    // Déterminer le type MIME
    let mimeType = 'application/octet-stream'
    if (document.extension === 'pdf') mimeType = 'application/pdf'
    else if (['jpg', 'jpeg'].includes(document.extension)) mimeType = 'image/jpeg'
    else if (document.extension === 'png') mimeType = 'image/png'
    else if (document.extension === 'gif') mimeType = 'image/gif'
    else if (document.extension === 'txt') mimeType = 'text/plain'
    else if (document.extension === 'doc') mimeType = 'application/msword'
    else if (document.extension === 'docx') mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    
    res.setHeader('Content-Type', mimeType)
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(document.fichier_associe || document.intitule_document || fileName)}"`)
    res.sendFile(filePath)
  } catch (err) { 
    next(err) 
  }
})

// Supprimer un document
router.post('/dossiers/:id/documents/:docId/delete', requireRole('Responsable administratif'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    
    // Vérifier la permission suppr_doc
    const [[userPerms]] = await pool.query(
      `SELECT suppr_doc FROM users WHERE id=?`,
      [user.id]
    )
    if (!userPerms?.suppr_doc) {
      return res.redirect(`/responsable/dossiers/${req.params.id}?error=permission_suppr_doc_requise`)
    }
    
    const dossierId = req.params.id
    const docId = req.params.docId
    
    // Vérifier que le document appartient au dossier et récupérer le nom du fichier
    const [docRows] = await pool.query(`
      SELECT id_document, fichier_associe FROM documents 
      WHERE id_document = ? AND id_dossier = ?
    `, [docId, dossierId])
    
    if (!docRows.length) {
      return res.redirect(`/responsable/dossiers/${dossierId}?error=document_non_trouve`)
    }
    
    // Supprimer le fichier physique s'il existe
    const fichier_associe = docRows[0].fichier_associe
    if (fichier_associe) {
      const fs = await import('fs')
      const filePath = path.join('C:', 'archipel', 'documents', fichier_associe)
      try {
        await fs.promises.unlink(filePath)
      } catch (err) {
        console.log('Impossible de supprimer le fichier physique:', err.message)
      }
    }
    
    // Supprimer le document de la base de données
    await pool.query(`
      DELETE FROM documents 
      WHERE id_document = ?
    `, [docId])
    
    // Log de l'opération
    await writeLog(req.originalUrl, req.session?.user?.username)
    
    res.redirect(`/responsable/dossiers/${dossierId}?success=document_supprime`)
  } catch (err) { 
    next(err) 
  }
})

export default router


