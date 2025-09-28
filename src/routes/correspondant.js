// moved below after router initialization
import express from 'express'
import multer from 'multer'
import path from 'path'
import { fileURLToPath } from 'url'
import { requireAnyRole } from './_middleware.js'
import pool from '../db/pool.js'
import { writeLog } from './_logger.js'

const router = express.Router()

// Profil Correspondant
router.get('/profil', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')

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

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Configuration de multer pour les uploads
const storage = multer.diskStorage({
	destination: function (req, file, cb) {
		cb(null, 'C:/archipel/documents')
	},
	filename: function (req, file, cb) {
		// Le nom sera généré par la route avec l'ID du document
		cb(null, 'temp-' + Date.now() + path.extname(file.originalname))
	}
})

const upload = multer({
	storage: storage,
	limits: {
		fileSize: 50 * 1024 * 1024 // 50MB max
	},
	fileFilter: function (req, file, cb) {
		// Vérifier les types de fichiers autorisés
		const allowedTypes = /jpeg|jpg|png|pdf|doc|docx|txt/
		const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase())
		const mimetype = allowedTypes.test(file.mimetype)
		
		if (mimetype && extname) {
			return cb(null, true)
		} else {
			cb(new Error('Type de fichier non autorisé. Formats acceptés: PDF, DOC, DOCX, TXT, JPG, PNG'))
		}
	}
})

// Assurer l'existence/migration de la table lots_versement (anciennement lots_dossiers)
async function ensureLotsVersementTable () {
    // Tenter de renommer l'ancienne table si elle existe
    try { await pool.query(`RENAME TABLE lots_dossiers TO lots_versement`) } catch (_) {}
    // Créer la nouvelle table si nécessaire
    await pool.query(`
        CREATE TABLE IF NOT EXISTS lots_versement (
            id_lot INT AUTO_INCREMENT PRIMARY KEY,
            code_lot VARCHAR(32) NOT NULL UNIQUE,
            date_creation TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            cree_par INT NOT NULL,
            statut ENUM('en-cours','cloture') NOT NULL DEFAULT 'en-cours',
            nb_uc INT NOT NULL DEFAULT 0,
            nb_dossiers INT NOT NULL DEFAULT 0,
            UNIQUE KEY uq_code_lot (code_lot),
            KEY idx_cree_par (cree_par)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `)
    // Ajouter la colonne statut si elle n'existe pas encore
    try { await pool.query(`ALTER TABLE lots_versement ADD COLUMN statut ENUM('en-cours','cloture','integre') NOT NULL DEFAULT 'en-cours'`) } catch (_) {}
    // Si la colonne existe déjà sans la valeur 'integre', la modifier
    try { await pool.query(`ALTER TABLE lots_versement MODIFY COLUMN statut ENUM('en-cours','cloture','integre') NOT NULL DEFAULT 'en-cours'`) } catch (_) {}
    // Ajouter les compteurs si absents
    try { await pool.query(`ALTER TABLE lots_versement ADD COLUMN nb_uc INT NOT NULL DEFAULT 0`) } catch (_) {}
    try { await pool.query(`ALTER TABLE lots_versement ADD COLUMN nb_dossiers INT NOT NULL DEFAULT 0`) } catch (_) {}
}

// Assurer l'existence de la table lot_dossiers (contenu d'un lot de versement)
async function ensureLotDossiersTable () {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS lot_dossiers (
            id_lotdossier INT AUTO_INCREMENT PRIMARY KEY,
            id_lot INT NOT NULL,
            numero_uc VARCHAR(64) NOT NULL,
            objet VARCHAR(255) NOT NULL,
            id_entite INT NOT NULL,
            id_classe INT NOT NULL,
            annee_debut INT NULL,
            annee_fin INT NULL,
            date_communicabilite DATE NULL,
            exemplaire ENUM('P','S') NULL,
            KEY idx_id_lot (id_lot),
            KEY idx_numero_uc (numero_uc),
            KEY idx_entite (id_entite),
            KEY idx_classe (id_classe)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `)
    // Ajouter colonne id_lot si manquante
    try { await pool.query(`ALTER TABLE lot_dossiers ADD COLUMN id_lot INT NOT NULL`) } catch(_) {}
    // Ajouter l'index si manquant
    try { await pool.query(`ALTER TABLE lot_dossiers ADD KEY idx_id_lot (id_lot)`) } catch(_) {}
    // Ajouter la contrainte de clé étrangère vers lots_versement(id_lot)
    try {
      await pool.query(`
        ALTER TABLE lot_dossiers
        ADD CONSTRAINT fk_lot_dossiers_lot
        FOREIGN KEY (id_lot) REFERENCES lots_versement(id_lot)`)
    } catch(_) {}
}

// Recherche dédiée Correspondant (même logique que /archiviste/recherche mais entités limitées)
router.get('/recherche', requireAnyRole('Correspondant archives'), async (req, res, next) => {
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
      // limiter aux entités de l'utilisateur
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
			searchBasePath: '/correspondant/recherche',
			exportPath: '/archiviste/recherche/export',
			classesPath: '/archiviste/recherche/classes',
			dossierDetailBasePath: '/correspondant/dossiers'
		})
  } catch (err) { next(err) }
})

router.get('/versements', requireAnyRole('Correspondant archives'), async (req, res, next) => {
    try {
        await ensureLotsVersementTable()
        await ensureLotDossiersTable()
        const user = req.session.user
        if (!user?.id) return res.redirect('/login')
        const codeFilter = (req.query.code_lot || '').trim()
        const page = Math.max(1, Number(req.query.page || 1))
        const pageSize = 10
        const offset = (page - 1) * pageSize
        const where = []
        const params = []
        // Limiter aux lots créés par l'utilisateur courant
        where.push('l.cree_par = ?'); params.push(user.id)
        if (codeFilter) { where.push('l.code_lot LIKE ?'); params.push('%' + codeFilter + '%') }
        const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : ''
        const [[cnt]] = await pool.query(`SELECT COUNT(*) AS n FROM lots_versement l ${whereSql}`, params)
        const [lots] = await pool.query(
            `SELECT l.id_lot, l.code_lot, l.date_creation, l.cree_par, l.statut, l.nb_uc, l.nb_dossiers, u.username AS cree_par_username
             FROM lots_versement l
             LEFT JOIN users u ON u.id = l.cree_par
             ${whereSql}
             ORDER BY l.date_creation DESC
             LIMIT ?, ?`,
            [...params, offset, pageSize]
        )
        res.render('correspondant_versements', { 
            title: 'Lot de versement', 
            lots, 
            total: cnt?.n || 0, 
            page, 
            pageSize, 
            code_lot: codeFilter, 
            success: req.query.success, 
            error: req.query.error,
            nonce: res.locals.nonce
        })
    } catch (err) { next(err) }
})
// Page d'export: sélection du lot, affichage détail + dossiers, boutons Exporter/Annuler
router.get('/versements/export', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    await ensureLotsVersementTable(); await ensureLotDossiersTable()
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const [lots] = await pool.query('SELECT id_lot, code_lot, statut, date_creation, nb_uc, nb_dossiers FROM lots_versement WHERE cree_par=? ORDER BY date_creation DESC', [user.id])
    const selectedId = Number(req.query.id_lot || 0)
    let lot = null
    let items = []
    if (selectedId) {
      const [[l]] = await pool.query('SELECT id_lot, code_lot, statut, date_creation, nb_uc, nb_dossiers FROM lots_versement WHERE id_lot=? AND cree_par=?', [selectedId, user.id])
      lot = l || null
      if (lot) {
        const [rows] = await pool.query(`
          SELECT ld.id_lotdossier, ld.numero_uc, ld.objet, ld.id_entite, ld.id_classe,
                 ld.annee_debut, ld.annee_fin, ld.date_communicabilite, ld.exemplaire,
                 e.nom_court AS entite_nom_court, c.code_classe
          FROM lot_dossiers ld
          LEFT JOIN entites e ON e.id_entite=ld.id_entite
          LEFT JOIN classes_dossiers c ON c.id_classe=ld.id_classe
          WHERE ld.id_lot=?
          ORDER BY ld.id_lotdossier DESC`, [selectedId])
        items = rows
      }
    }
    res.render('correspondant_versements_export.ejs', { title: "Exportation d'un lot de versement", lots, selectedId, lot, items, nonce: res.locals.nonce })
  } catch (err) { next(err) }
})

// Endpoint CSV: nom de fichier = code_lot.csv
router.get('/versements/export/:id_lot.csv', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const idLot = Number(req.params.id_lot || 0)
    if (!idLot) return res.status(400).send('Lot invalide')
    const [[lot]] = await pool.query('SELECT id_lot, code_lot FROM lots_versement WHERE id_lot=? AND cree_par=?', [idLot, user.id])
    if (!lot) return res.status(404).send('Lot introuvable')
    const [rows] = await pool.query(`
      SELECT ld.numero_uc, ld.objet, ld.id_entite, ld.id_classe,
             ld.annee_debut, ld.annee_fin, ld.date_communicabilite, ld.exemplaire
      FROM lot_dossiers ld
      WHERE ld.id_lot=?
      ORDER BY ld.id_lotdossier ASC`, [idLot])
    const header = ['numero_uc','objet','id_entite','id_classe','annee_debut','annee_fin','date_communicabilite','date_elimination','exemplaire']
    const escapeCsv = (v) => {
      if (v === null || typeof v === 'undefined') return ''
      const s = String(v)
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
    }
    const formatYmd = (value) => {
      try {
        if (!value) return ''
        if (typeof value === 'string') {
          // Déjà au bon format YYYY-MM-DD
          if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
          const d = new Date(value)
          if (!isNaN(d.valueOf())) return d.toISOString().slice(0,10)
          return ''
        }
        if (value instanceof Date && !isNaN(value.valueOf())) {
          return value.toISOString().slice(0,10)
        }
        const d = new Date(value)
        if (!isNaN(d.valueOf())) return d.toISOString().slice(0,10)
        return ''
      } catch (_) { return '' }
    }
    const lines = [header.join(',')]
    for (const r of rows) {
      lines.push([
        escapeCsv(r.numero_uc),
        escapeCsv(r.objet),
        r.id_entite || '',
        r.id_classe || '',
        r.annee_debut || '',
        r.annee_fin || '',
        formatYmd(r.date_communicabilite),
        '',
        r.exemplaire || ''
      ].join(','))
    }
    const fileName = `${lot.code_lot}.csv`
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.send('\uFEFF' + lines.join('\n'))
  } catch (err) { next(err) }
})

// Créer un lot de versement
router.post('/versements/lots', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    await ensureLotsVersementTable()
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const codeFromBody = (req.body.code_lot || '').trim()
    const code = codeFromBody || ('LOT-' + new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14))
    await pool.query('INSERT INTO lots_versement (code_lot, cree_par) VALUES (?, ?)', [code, user.id])
    res.redirect('/correspondant/versements?success=lot_cree')
  } catch (err) { 
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.redirect('/correspondant/versements?error=code_lot_existant')
    }
    next(err) 
  }
})

// Clôturer un lot de versement
router.post('/versements/lots/:id/cloturer', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const idLot = Number(req.params.id || 0)
    if (!idLot) return res.redirect('/correspondant/versements?error=lot_invalide')
    const [result] = await pool.query(
      "UPDATE lots_versement SET statut='cloture' WHERE id_lot=? AND cree_par=? AND statut='en-cours'",
      [idLot, user.id]
    )
    if (!result.affectedRows) {
      return res.redirect('/correspondant/versements?error=lot_non_modifie')
    }
    await writeLog(req.originalUrl, req.session?.user?.username)
    return res.redirect('/correspondant/versements?success=lot_cloture')
  } catch (err) { next(err) }
})

// Réouverture d'un lot clôturé par son créateur
router.post('/versements/lots/:id/reouvrir', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const idLot = Number(req.params.id || 0)
    if (!idLot) return res.redirect('/correspondant/versements?error=lot_invalide')
    const [result] = await pool.query(
      "UPDATE lots_versement SET statut='en-cours' WHERE id_lot=? AND cree_par=? AND statut='cloture'",
      [idLot, user.id]
    )
    if (!result.affectedRows) {
      return res.redirect('/correspondant/versements?error=lot_non_modifie')
    }
    await writeLog(req.originalUrl, req.session?.user?.username)
    return res.redirect('/correspondant/versements?success=lot_reouvert')
  } catch (err) { next(err) }
})

// Route pour charger les classes via AJAX
router.get('/associer-documents/classes', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.status(401).json({ error: 'Non autorisé' })
		
		const id_entite = req.query.id_entite
		if (!id_entite) {
			return res.json([])
		}
		
		// Vérifier que l'utilisateur a accès à cette entité
		const [userEntites] = await pool.query(`
			SELECT 1 FROM user_entites 
			WHERE user_id = ? AND entite_id = ?
		`, [user.id, id_entite])
		
		if (userEntites.length === 0) {
			return res.status(403).json({ error: 'Accès refusé à cette entité' })
		}
		
		const [rows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [id_entite])
		res.json(rows)
	} catch (err) {
		next(err)
	}
})

router.get('/associer-documents', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		// Récupérer les entités de l'utilisateur pour le formulaire de recherche
		const [entites] = await pool.query(`
			SELECT e.id_entite, e.nom_court 
			FROM entites e
			INNER JOIN user_entites ue ON ue.entite_id = e.id_entite
			WHERE ue.user_id = ?
			ORDER BY e.nom_court ASC
		`, [user.id])
		
		// Récupérer les classes si une entité est sélectionnée
		let classes = []
		if (req.query.id_entite) {
			const [cls] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [req.query.id_entite])
			classes = cls
		}
		
		// Effectuer la recherche si des critères sont fournis
		const q = req.query
		const hasFilters = Boolean(q.id_entite || q.id_classe || q.annee_debut || q.annee_fin || q.id_dossier || q.numero_uc || q.objet_q)
		let results = []
		
		if (hasFilters) {
			const where = ['d.statut = "POS"'] // Seulement les dossiers positionnés
			const params = []
			
			// Restreindre aux entités de l'utilisateur
			where.push('d.id_entite IN (SELECT entite_id FROM user_entites WHERE user_id = ?)')
			params.push(user.id)
			
			if (q.id_entite) { where.push('d.id_entite=?'); params.push(q.id_entite) }
			if (q.id_classe) { where.push('d.id_classe=?'); params.push(q.id_classe) }
			if (q.id_dossier) { where.push('d.id_dossier=?'); params.push(q.id_dossier) }
			if (q.numero_uc) { where.push('d.numero_uc=?'); params.push(q.numero_uc) }
			if (q.objet_q) { where.push('d.objet LIKE ?'); params.push('%' + q.objet_q + '%') }
			if (q.annee_debut) { where.push('d.annee_debut >= ?'); params.push(q.annee_debut) }
			if (q.annee_fin) { where.push('d.annee_fin <= ?'); params.push(q.annee_fin) }

			const sql = `
				SELECT d.id_dossier, d.numero_uc, d.objet, d.statut, d.annee_debut, d.annee_fin, d.exemplaire,
				       e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule
				FROM dossiers d
				JOIN entites e ON e.id_entite = d.id_entite
				JOIN classes_dossiers c ON c.id_classe = d.id_classe
				WHERE ${where.join(' AND ')}
				ORDER BY d.numero_uc ASC
			`
			const [rows] = await pool.query(sql, params)
			results = rows
		}
		
		res.render('correspondant_associer_documents', { 
			title: 'Associer des documents', 
			entites,
			classes,
			q,
			results,
			user: req.session.user
		})
	} catch (err) { 
		next(err) 
	}
})

router.get('/reservations', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		const [rows] = await pool.query(`
			SELECT r.id_reservation, r.date_reservation, r.commentaire, r.statut,
			       d.id_dossier, d.numero_uc, d.objet,
			       e.nom_court AS entite
			FROM reservations r
			JOIN dossiers d ON d.id_dossier=r.id_dossier
			JOIN entites e ON e.id_entite=d.id_entite
			WHERE r.statut='en_cours' AND r.id_user=?
			ORDER BY r.date_reservation DESC`, [user.id])
    res.render('correspondant_reservations', { 
			title: 'Mes réservations', 
			reservations: rows,
      success: req.query.success,
      nonce: res.locals.nonce 
		})
	} catch (err) { next(err) }
})

router.get('/reservations/:id', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		const id = Number(req.params.id)
		const [rows] = await pool.query(`
			SELECT r.*, d.id_dossier, d.numero_uc, d.objet, e.nom_court AS entite
			FROM reservations r
			JOIN dossiers d ON d.id_dossier=r.id_dossier
			JOIN entites e ON e.id_entite=d.id_entite
			WHERE r.id_reservation=? AND r.id_user=? AND r.statut='en_cours'`, [id, user.id])
		if (!rows.length) return res.sendStatus(404)
		res.render('correspondant_reservation_detail', { title: 'Ma réservation', reservation: rows[0] })
	} catch (err) { next(err) }
})

router.post('/reservations/:id/delete', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		const id = Number(req.params.id)
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const [[row]] = await conn.query(
        'SELECT id_dossier FROM reservations WHERE id_reservation=? AND id_user=? AND statut=\'en_cours\'',
        [id, user.id]
      )
      if (!row) { await conn.rollback(); conn.release(); return res.redirect('/correspondant/reservations') }
      await conn.query("DELETE FROM reservations WHERE id_reservation=? AND id_user=? AND statut='en_cours'", [id, user.id])
      const idDossier = row.id_dossier
      await conn.query("UPDATE dossiers SET statut='POS' WHERE id_dossier=?", [idDossier])
      await conn.commit()
    } catch (e) {
      try { await conn.rollback() } catch(_) {}
      conn.release()
      throw e
    }
		await writeLog(req.originalUrl, req.session?.user?.username)
		res.redirect('/correspondant/reservations')
	} catch (err) { next(err) }
})

router.get('/prelevements', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		const [rows] = await pool.query(`
			SELECT p.id_prelevement, p.date_prelevement, p.statut, d.id_dossier
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier=p.id_dossier
			WHERE p.statut='en_cours' AND p.id_user=?
			ORDER BY p.date_prelevement DESC`, [user.id])
		res.render('correspondant_prelevements', { title: 'Mes prélèvements', prelevements: rows })
	} catch (err) { next(err) }
})

// Créer des réservations depuis la recherche
router.post('/reservations/create-from-search', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		console.log('Utilisateur de session:', user)
		if (!user?.id) {
			console.log('Pas d\'ID utilisateur dans la session')
			return res.redirect('/login')
		}
		
		let dossierIds = req.body.dossier_ids
		const commentaire = req.body.commentaire || 'Réservation depuis la recherche'
		
		console.log('Données reçues:', req.body)
		console.log('dossierIds:', dossierIds, 'Type:', typeof dossierIds)
		
		// S'assurer que dossierIds est un tableau
		if (typeof dossierIds === 'string') {
			dossierIds = [dossierIds]
		}
		
		// Filtrer les valeurs vides
		if (Array.isArray(dossierIds)) {
			dossierIds = dossierIds.filter(id => id && id.trim() !== '')
		}
		
		console.log('dossierIds après traitement:', dossierIds, 'Longueur:', dossierIds?.length)
		
		if (!dossierIds || !Array.isArray(dossierIds) || dossierIds.length === 0) {
			return res.status(400).render('archiviste_recherche', { 
				title: 'Recherche de dossiers', 
				error: 'Aucun dossier sélectionné',
				user: req.session.user 
			})
		}
		
		// Vérifier que tous les dossiers ont le statut POS et vérifier la communicabilité
		const [dossiers] = await pool.query(`
			SELECT id_dossier, statut, numero_uc, objet, date_communicabilite
			FROM dossiers 
			WHERE id_dossier IN (${dossierIds.map(() => '?').join(',')})`, dossierIds)
		
		const nonPosDossiers = dossiers.filter(d => d.statut !== 'POS')
		if (nonPosDossiers.length > 0) {
			return res.status(400).render('archiviste_recherche', { 
				title: 'Recherche de dossiers', 
				error: `Certains dossiers ne sont pas positionnés (statut POS requis): ${nonPosDossiers.map(d => d.id_dossier).join(', ')}`,
				user: req.session.user 
			})
		}

		// Vérifier communicabilité: autoriser uniquement si date_communicabilite <= aujourd'hui
		const today = new Date(); today.setHours(0,0,0,0)
		const nonCommunicables = dossiers.filter(d => {
			if (!d.date_communicabilite) return true
			try {
				const dc = new Date(d.date_communicabilite)
				dc.setHours(0,0,0,0)
				return dc.getTime() > today.getTime()
			} catch (_) { return true }
		})
		if (nonCommunicables.length > 0) {
			return res.status(400).render('archiviste_recherche', {
				title: 'Recherche de dossiers',
				error: `Certains dossiers ne sont pas communicables (date de communicabilité non atteinte): ${nonCommunicables.map(d => d.id_dossier).join(', ')}`,
				user: req.session.user
			})
		}
		
		// Démarrer une transaction
		const conn = await pool.getConnection()
		await conn.beginTransaction()
		
		try {
			console.log('Début création des réservations pour:', dossierIds)
			console.log('Utilisateur ID:', user.id)
			console.log('Commentaire:', commentaire)
			
			// Créer les réservations
			const reservations = []
			for (const dossierId of dossierIds) {
				console.log('Création réservation pour dossier:', dossierId)
				const [result] = await conn.query(`
					INSERT INTO reservations (id_user, id_dossier, date_reservation, statut, commentaire)
					VALUES (?, ?, NOW(), 'en_cours', ?)
				`, [user.id, dossierId, commentaire])
				console.log('Réservation créée avec ID:', result.insertId)
				reservations.push(result.insertId)
				
					await writeLog(req.originalUrl, req.session?.user?.username)
			}
			
			// Mettre à jour le statut des dossiers à "RES"
			await conn.query(`
				UPDATE dossiers 
				SET statut = 'RES' 
				WHERE id_dossier IN (${dossierIds.map(() => '?').join(',')})
			`, dossierIds)
			
			// Valider la transaction
			await conn.commit()
			
			// Vérifier que les réservations ont été créées
			const [verification] = await pool.query(`
				SELECT id_reservation, id_dossier, statut, commentaire 
				FROM reservations 
				WHERE id_user = ? AND id_dossier IN (${dossierIds.map(() => '?').join(',')})
				ORDER BY id_reservation DESC
			`, [user.id, ...dossierIds])
			console.log('Réservations créées (vérification):', verification)
			
			// Log de chaque réservation individuellement
			for (const reservationId of reservations) {
				await writeLog(req.originalUrl, req.session?.user?.username)
			}
			
			// Refaire la recherche pour réafficher les résultats mis à jour
			const q = req.body
			const [entites] = await pool.query('SELECT id_entite, nom_court FROM entites ORDER BY nom_court ASC')
			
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
			
			res.render('archiviste_recherche', { 
				title: 'Recherche de dossiers', 
				entites, 
				classes, 
				q, 
				results, 
				user: req.session.user,
				success: `${reservations.length} réservation(s) créée(s) avec succès. Statut des dossiers mis à jour.`
			})
			
		} catch (err) {
			await conn.rollback()
			throw err
		} finally {
			conn.release()
		}
	} catch (err) { next(err) }
})

// Gestion des documents d'un dossier
router.get('/dossiers/:id/documents', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		const dossierId = req.params.id
		
		// Récupérer les informations du dossier (tous statuts sauf éliminé)
		const [dossierRows] = await pool.query(`
			SELECT d.id_dossier, d.numero_uc, d.objet, d.statut,
			       e.nom_court AS entite, c.code_classe, c.intitule AS classe_intitule
			FROM dossiers d
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN classes_dossiers c ON c.id_classe = d.id_classe
			WHERE d.id_dossier = ? AND d.statut != 'ELI'
		`, [dossierId])
		
		if (!dossierRows.length) {
			return res.status(404).render('error', { 
				title: 'Dossier non trouvé', 
				message: 'Ce dossier n\'existe pas ou n\'est pas accessible.' 
			})
		}
		
		const dossier = dossierRows[0]
		
		// Récupérer les documents du dossier
		const [documents] = await pool.query(`
			SELECT id_document, intitule_document, fichier_associe
			FROM documents
			WHERE id_dossier = ?
			ORDER BY intitule_document ASC
		`, [dossierId])
		
		res.render('correspondant_dossier_documents', { 
			title: `Documents - ${dossier.numero_uc}`, 
			dossier,
			documents,
			success: req.query.success,
			error: req.query.error,
			layout: 'layout'
		})
	} catch (err) { 
		next(err) 
	}
})

// Ajouter un document
router.post('/dossiers/:id/documents', requireAnyRole('Correspondant archives'), upload.single('fichier_associe'), async (req, res, next) => {
	try {
		console.log('=== AJOUT DOCUMENT DEBUG ===')
		console.log('User:', req.session.user?.id)
		console.log('Dossier ID:', req.params.id)
		console.log('Body:', req.body)
		console.log('File:', req.file)
		
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		// Vérifier la permission ajout_doc
		const [[userPerms]] = await pool.query(
			`SELECT ajout_doc FROM users WHERE id=?`,
			[user.id]
		)
		console.log('User permissions:', userPerms)
		if (!userPerms?.ajout_doc) {
			return res.redirect(`/correspondant/dossiers/${req.params.id}/documents?error=permission_ajout_doc_requise`)
		}
		
		const dossierId = req.params.id
		const { intitule_document } = req.body
		
		// Vérifier que le dossier existe et est accessible (tous statuts sauf éliminé)
		const [dossierRows] = await pool.query(`
			SELECT id_dossier, statut FROM dossiers 
			WHERE id_dossier = ? AND statut != 'ELI'
		`, [dossierId])
		
		console.log('Dossier rows:', dossierRows)
		if (!dossierRows.length) {
			return res.redirect(`/correspondant/dossiers/${dossierId}?error=dossier_non_trouve`)
		}
		
		// Obtenir le nom original du fichier sélectionné (à stocker en base)
		let fichier_associe = null
		if (req.file) {
			fichier_associe = req.file.originalname
			console.log('Fichier original sélectionné:', fichier_associe)
		}
		
		// Ajouter le document
		console.log('Insertion du document en base...')
		const [result] = await pool.query(`
			INSERT INTO documents (id_dossier, intitule_document, fichier_associe, extension, operateur)
			VALUES (?, ?, ?, ?, ?)
		`, [dossierId, intitule_document, fichier_associe, req.file ? path.extname(req.file.originalname).substring(1) : null, user.id])
		
		console.log('Document inséré avec ID:', result.insertId)
		
		// Renommer le fichier temporaire avec l'ID du document
		if (req.file && result.insertId) {
			const extension = path.extname(req.file.originalname)
			const newFileName = `${result.insertId}${extension}`
			const oldPath = req.file.path
			const newPath = path.join('C:/archipel/documents', newFileName)
			
			console.log('Renommage du fichier:', oldPath, '->', newPath)
			
			const fs = await import('fs')
			fs.renameSync(oldPath, newPath)
			
			// Ne pas modifier fichier_associe en base (conserver le nom original)
			console.log('Fichier renommé avec succès (stocké sur disque sous):', newFileName)
		}
		
		// Log de l'opération
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		console.log('Redirection vers la page de détail...')
		res.redirect(`/correspondant/dossiers/${dossierId}?success=document_ajoute`)
	} catch (err) { 
		console.error('ERREUR dans ajout document:', err)
		next(err) 
	}
})

// Modifier un document
router.post('/dossiers/:id/documents/:docId/edit', requireAnyRole('Correspondant archives'), upload.single('fichier_associe'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		// Vérifier la permission ajout_doc
		const [[userPerms]] = await pool.query(
			`SELECT ajout_doc FROM users WHERE id=?`,
			[user.id]
		)
		if (!userPerms?.ajout_doc) {
			return res.redirect(`/correspondant/dossiers/${req.params.id}/documents?error=permission_ajout_doc_requise`)
		}
		
		const dossierId = req.params.id
		const docId = req.params.docId
		const { intitule_document } = req.body
		
		// Vérifier que le document appartient au dossier
		const [docRows] = await pool.query(`
			SELECT id_document, fichier_associe FROM documents 
			WHERE id_document = ? AND id_dossier = ?
		`, [docId, dossierId])
		
		if (!docRows.length) {
			return res.redirect(`/correspondant/dossiers/${dossierId}/documents?error=document_non_trouve`)
		}
		
		// Obtenir le nom du fichier (nouveau ou existant)
		let fichier_associe = docRows[0].fichier_associe // Garder l'ancien fichier par défaut
		if (req.file) {
			// Supprimer l'ancien fichier s'il existe
			if (fichier_associe) {
				const fs = await import('fs')
				const oldFilePath = path.join(__dirname, '../public/uploads/documents', fichier_associe)
				try {
					await fs.promises.unlink(oldFilePath)
				} catch (err) {
					console.log('Impossible de supprimer l\'ancien fichier:', err.message)
				}
			}
			fichier_associe = req.file.filename
		}
		
		// Modifier le document
		await pool.query(`
			UPDATE documents 
			SET intitule_document = ?, fichier_associe = ?
			WHERE id_document = ?
		`, [intitule_document, fichier_associe, docId])
		
		// Log de l'opération
		await writeLog(req.originalUrl, req.session?.user?.username)
		
		res.redirect(`/correspondant/dossiers/${dossierId}/documents?success=document_modifie`)
	} catch (err) { 
		next(err) 
	}
})

// Supprimer un document
router.post('/dossiers/:id/documents/:docId/delete', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		// Vérifier la permission suppr_doc
		const [[userPerms]] = await pool.query(
			`SELECT suppr_doc FROM users WHERE id=?`,
			[user.id]
		)
		if (!userPerms?.suppr_doc) {
			return res.redirect(`/correspondant/dossiers/${req.params.id}?error=permission_suppr_doc_requise`)
		}
		
		const dossierId = req.params.id
		const docId = req.params.docId
		
		// Vérifier que le document appartient au dossier et récupérer ses infos
		const [docRows] = await pool.query(`
			SELECT id_document, fichier_associe, extension FROM documents 
			WHERE id_document = ? AND id_dossier = ?
		`, [docId, dossierId])
		
		if (!docRows.length) {
			return res.redirect(`/correspondant/dossiers/${dossierId}/documents?error=document_non_trouve`)
		}
		
		// Supprimer le fichier physique s'il existe (nom sur disque = id.extension)
		const fs = await import('fs')
		const ext = docRows[0].extension
		if (ext) {
			const filePath = path.join('C:', 'archipel', 'documents', `${docId}.${ext}`)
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
		
		res.redirect(`/correspondant/dossiers/${dossierId}?success=document_supprime`)
	} catch (err) { 
		next(err) 
	}
})

// Route pour voir les dossiers (Correspondant archives)
router.get('/dossiers', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		const [rows] = await pool.query(`
			SELECT d.id_dossier, d.numero_uc, d.objet, d.statut,
				   e.nom_court AS entite,
				   c.code_classe AS classe
			FROM dossiers d
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN classes_dossiers c ON c.id_classe = d.id_classe
			JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
			ORDER BY d.id_dossier DESC
			LIMIT 50`, [user.id])
		
		res.render('correspondant_dossiers', { title: 'Dossiers', dossiers: rows })
	} catch (err) { next(err) }
})

// Route pour voir un dossier spécifique (Correspondant archives)
router.get('/dossiers/:id', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		const id = Number(req.params.id || 0)
		if (!user?.id || !id) return res.redirect('/correspondant/dossiers')
		
		const [rows] = await pool.query(`
			SELECT d.*, e.nom_court AS entite, c.code_classe AS classe, c.intitule AS classe_intitule
			FROM dossiers d
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN classes_dossiers c ON c.id_classe = d.id_classe
			JOIN user_entites ue ON ue.entite_id = d.id_entite AND ue.user_id = ?
			WHERE d.id_dossier = ?`, [user.id, id])
		
		if (!rows.length) return res.redirect('/correspondant/dossiers')
		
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
			? `/correspondant/recherche?${new URLSearchParams(searchParams).toString()}`
			: '/correspondant/dossiers'
		
		res.render('correspondant_dossier_detail', { 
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

// Route pour télécharger/visualiser un document
router.get('/documents/:id', requireAnyRole('Correspondant archives'), async (req, res, next) => {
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
		
		// Déterminer le type MIME selon l'extension
		const extLower = String(document.extension || '').toLowerCase()
		let mimeType = 'application/octet-stream'
		let disposition = 'inline'
		if (extLower === 'pdf') mimeType = 'application/pdf'
		else if (['jpg','jpeg'].includes(extLower)) mimeType = 'image/jpeg'
		else if (extLower === 'png') mimeType = 'image/png'
		else if (extLower === 'gif') mimeType = 'image/gif'
		else if (extLower === 'txt') mimeType = 'text/plain'
		else if (extLower === 'doc') { mimeType = 'application/msword'; disposition = 'attachment' }
		else if (extLower === 'docx') { mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; disposition = 'attachment' }
		
		res.setHeader('Content-Type', mimeType)
		res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(document.fichier_associe || document.intitule_document || fileName)}"`)
		res.sendFile(filePath)
	} catch (err) { next(err) }
})

// Route pour voir les entités du correspondant
router.get('/entites', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		const user = req.session.user
		if (!user?.id) return res.redirect('/login')
		
		const [rows] = await pool.query(`
			SELECT e.id_entite, e.nom_court, e.nom_long, e.description
			FROM entites e
			JOIN user_entites ue ON ue.entite_id = e.id_entite
			WHERE ue.user_id = ?
			ORDER BY e.nom_court`, [user.id])
		
		res.render('correspondant_entites', { title: 'Mes entités', entites: rows })
	} catch (err) { next(err) }
})

// Route pour changer le mot de passe du correspondant
router.get('/changer-mot-de-passe', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	res.render('correspondant_changer_mot_de_passe', { title: 'Réinitialisation du mot de passe', showConfirmation: true })
})

router.post('/changer-mot-de-passe', requireAnyRole('Correspondant archives'), async (req, res, next) => {
	try {
		// Afficher le message de confirmation que l'email a été envoyé
		res.render('correspondant_changer_mot_de_passe', { 
			title: 'Réinitialisation du mot de passe', 
			success: 'Un mail a été envoyé à l\'administrateur pour réinitialiser votre mot de passe',
			showConfirmation: false
		})
	} catch (err) { next(err) }
})

export default router


// Page Edition d'un lot: sélectionner un lot, afficher détail, ajouter des dossiers et lister
router.get('/versements/edition', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    await ensureLotsVersementTable(); await ensureLotDossiersTable()
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    // Entités de l'utilisateur
    const [entites] = await pool.query(
      `SELECT e.id_entite, e.nom_court
       FROM entites e JOIN user_entites ue ON ue.entite_id=e.id_entite
       WHERE ue.user_id=? ORDER BY e.nom_court ASC`, [user.id])
    const [lots] = await pool.query('SELECT id_lot, code_lot, statut FROM lots_versement WHERE cree_par=? ORDER BY date_creation DESC', [user.id])
    const selectedId = Number(req.query.id_lot || 0)
    let lot = null
    let items = []
    if (selectedId) {
      const [[l]] = await pool.query('SELECT id_lot, code_lot, statut, date_creation FROM lots_versement WHERE id_lot=? AND cree_par=?', [selectedId, user.id])
      lot = l || null
      if (lot) {
        const [rows] = await pool.query(`
          SELECT ld.id_lotdossier, ld.numero_uc, ld.objet, ld.id_entite, ld.id_classe,
                 ld.annee_debut, ld.annee_fin, ld.date_communicabilite, ld.exemplaire,
                 e.nom_court AS entite_nom_court, c.code_classe
          FROM lot_dossiers ld
          LEFT JOIN entites e ON e.id_entite=ld.id_entite
          LEFT JOIN classes_dossiers c ON c.id_classe=ld.id_classe
          WHERE ld.id_lot=?
          ORDER BY ld.id_lotdossier DESC`, [selectedId])
        items = rows
      }
    }
    res.render('correspondant_versements_edition', { title: 'Edition lot de versement', lots, selectedId, lot, items, entites, nonce: res.locals.nonce })
  } catch (err) { next(err) }
})

// Ajouter un dossier au lot
router.post('/versements/edition/:id_lot/ajouter', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.redirect('/login')
    const idLot = Number(req.params.id_lot)
    const body = req.body
    const id_lotdossier = body.id_lotdossier ? Number(body.id_lotdossier) : 0
    const numero_uc = String(body.numero_uc||'').trim()
    const objet = String(body.objet||'').trim()
    const id_entite = Number(body.id_entite||0)
    const id_classe = Number(body.id_classe||0)
    const annee_debut = body.annee_debut ? Number(body.annee_debut) : null
    const annee_fin = body.annee_fin ? Number(body.annee_fin) : null
    const date_communicabilite = body.date_communicabilite ? String(body.date_communicabilite).slice(0,10) : null
    const exemplaire = body.exemplaire ? String(body.exemplaire).toUpperCase() : null
    if (!idLot || !numero_uc || !objet || !id_entite || !id_classe) return res.redirect('/correspondant/versements/edition?id_lot='+encodeURIComponent(idLot))
    // Interdire ajout si lot clôturé ou intégré
    const [[lotState]] = await pool.query('SELECT statut, cree_par FROM lots_versement WHERE id_lot=?', [idLot])
    if (!lotState || (lotState.statut === 'cloture' || lotState.statut === 'integre')) {
      return res.redirect('/correspondant/versements/edition?id_lot='+encodeURIComponent(idLot))
    }
    if (id_lotdossier > 0) {
      // Edition: mettre à jour l'élément existant
      await pool.query(
        `UPDATE lot_dossiers 
         SET numero_uc=?, objet=?, id_entite=?, id_classe=?, annee_debut=?, annee_fin=?, date_communicabilite=?, exemplaire=?
         WHERE id_lotdossier=? AND id_lot=?`,
        [numero_uc, objet, id_entite, id_classe, annee_debut, annee_fin, date_communicabilite, exemplaire, id_lotdossier, idLot]
      )
    } else {
      // Ajout
      await pool.query(
        `INSERT INTO lot_dossiers (id_lot, numero_uc, objet, id_entite, id_classe, annee_debut, annee_fin, date_communicabilite, exemplaire) 
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [idLot, numero_uc, objet, id_entite, id_classe, annee_debut, annee_fin, date_communicabilite, exemplaire]
      )
      // MAJ compteurs
      await pool.query(`UPDATE lots_versement SET nb_uc=nb_uc+1, nb_dossiers=nb_dossiers+1 WHERE id_lot=?`, [idLot])
    }
    await writeLog(req.originalUrl, req.session?.user?.username)
    res.redirect('/correspondant/versements/edition?id_lot='+encodeURIComponent(idLot))
  } catch (err) { next(err) }
})

// Liste des classes pour une entité (Correspondant)
router.get('/versements/classes', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const user = req.session.user
    if (!user?.id) return res.status(401).json({ error: 'Non autorisé' })
    const id_entite = req.query.id_entite
    if (!id_entite) return res.json([])
    // Optionnel: vérifier que l'entité appartient à l'utilisateur
    const [[own]] = await pool.query('SELECT 1 FROM user_entites WHERE user_id=? AND entite_id=? LIMIT 1', [user.id, id_entite])
    if (!own) return res.json([])
    const [rows] = await pool.query('SELECT id_classe, code_classe, intitule FROM classes_dossiers WHERE id_entite=? ORDER BY code_classe ASC', [id_entite])
    res.json(rows)
  } catch (err) { next(err) }
})

// Supprimer un dossier du lot
router.post('/versements/edition/:id_lot/dossiers/:id_lotdossier/delete', requireAnyRole('Correspondant archives'), async (req, res, next) => {
  try {
    const idLot = Number(req.params.id_lot)
    const idLotDos = Number(req.params.id_lotdossier)
    // Interdire suppression si lot clôturé ou intégré
    const [[lotState]] = await pool.query('SELECT statut FROM lots_versement WHERE id_lot=?', [idLot])
    if (!lotState || (lotState.statut === 'cloture' || lotState.statut === 'integre')) {
      return res.redirect('/correspondant/versements/edition?id_lot='+encodeURIComponent(idLot))
    }
    await pool.query('DELETE FROM lot_dossiers WHERE id_lotdossier=? AND id_lot=?', [idLotDos, idLot])
    await pool.query('UPDATE lots_versement SET nb_dossiers=GREATEST(nb_dossiers-1,0) WHERE id_lot=?', [idLot])
    await writeLog(req.originalUrl, req.session?.user?.username)
    res.redirect('/correspondant/versements/edition?id_lot='+encodeURIComponent(idLot))
  } catch (err) { next(err) }
})
