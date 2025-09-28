import express from 'express'
import { requireRole } from './_middleware.js'
import pool from '../db/pool.js'
import { writeLog } from './_logger.js'
import nodemailer from 'nodemailer'

const router = express.Router()

// Configuration de l'email (à adapter selon votre serveur SMTP)
let transporter = null

try {
	// Mode test si pas de configuration SMTP
	if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
		console.log('Mode test: Configuration SMTP non trouvée, utilisation du mode test')
		transporter = nodemailer.createTransport({
			streamTransport: true,
			newline: 'unix',
			buffer: true
		})
	} else {
		transporter = nodemailer.createTransport({
			host: process.env.SMTP_HOST,
			port: parseInt(process.env.SMTP_PORT) || 587,
			secure: process.env.SMTP_SECURE === 'true',
			auth: {
				user: process.env.SMTP_USER,
				pass: process.env.SMTP_PASS
			}
		})
	}
} catch (error) {
	console.error('Erreur configuration nodemailer:', error)
}

// Page de relance
router.get('/archiviste/communication/relance', requireRole('Archiviste'), async (req, res, next) => {
	try {
		// Récupérer les prélèvements en retard (date_prelevement + duree_prelevement < date actuelle)
		const [prelevements] = await pool.query(`
			SELECT p.*, d.numero_uc, d.objet, e.nom_court AS entite, u.full_name AS nom_complet, u.email,
			       DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) AS date_retour_prevue,
			       DATEDIFF(CURDATE(), DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY)) AS jours_retard
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier = p.id_dossier
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN users u ON u.id = p.id_user
			WHERE p.statut = 'en_cours'
			  AND p.duree_prelevement IS NOT NULL
			  AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE()
			ORDER BY jours_retard DESC, p.date_prelevement ASC
		`)
		
		res.render('archiviste_communication_relance', { 
			title: 'Relance des prélèvements', 
			prelevements,
			messageRelance: req.query.message || ''
		})
	} catch (err) { next(err) }
})

// Envoyer les relances
router.post('/archiviste/communication/relance/send', requireRole('Archiviste'), async (req, res, next) => {
	try {
		console.log('=== DÉBUT RELANCE ===')
		console.log('Données reçues:', req.body)
		const prelevementIds = req.body.prelevement_ids
		const messageRelance = req.body.message_relance || 'Bonjour,\n\nNous vous rappelons que vous avez prélevé le(s) dossier(s) suivant(s) et que ceux-ci doivent être retournés dans les plus brefs délais.\n\nMerci de votre collaboration.\n\nCordialement,\nL\'équipe des Archives'
		
		console.log('Envoi de relances pour les prélèvements:', prelevementIds)
		
		if (!prelevementIds || !Array.isArray(prelevementIds) || prelevementIds.length === 0) {
			return res.status(400).render('archiviste_communication_relance', { 
				title: 'Relance des prélèvements', 
				error: 'Aucun prélèvement sélectionné',
				prelevements: []
			})
		}
		
		// Récupérer les détails des prélèvements sélectionnés
		const [prelevements] = await pool.query(`
			SELECT p.*, d.numero_uc, d.objet, e.nom_court AS entite, u.full_name AS nom_complet, u.email
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier = p.id_dossier
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN users u ON u.id = p.id_user
			WHERE p.id_prelevement IN (${prelevementIds.map(() => '?').join(',')})
		`, prelevementIds)
		
		// Grouper par correspondant pour envoyer un email par correspondant
		const correspondants = {}
		prelevements.forEach(p => {
			if (!correspondants[p.id_user]) {
				correspondants[p.id_user] = {
					nom: p.nom_complet,
					email: p.email,
					prelevements: []
				}
			}
			correspondants[p.id_user].prelevements.push(p)
		})
		
		// Envoyer un email à chaque correspondant
		const emailsEnvoyes = []
		const emailsEchoues = []
		
		console.log('Début envoi des emails à', Object.keys(correspondants).length, 'correspondants')
		console.log('Configuration SMTP:', {
			host: process.env.SMTP_HOST || 'NON CONFIGURÉ',
			port: process.env.SMTP_PORT || 'NON CONFIGURÉ',
			user: process.env.SMTP_USER || 'NON CONFIGURÉ',
			hasPass: !!process.env.SMTP_PASS
		})
		
		if (!transporter) {
			throw new Error('Configuration email non disponible')
		}
		
		for (const [userId, correspondant] of Object.entries(correspondants)) {
			try {
				console.log('Envoi email à:', correspondant.email)
				
				// Construire le contenu de l'email
				let contenuEmail = messageRelance + '\n\n'
				contenuEmail += 'Détails des prélèvements :\n'
				contenuEmail += '='.repeat(50) + '\n'
				
				correspondant.prelevements.forEach(p => {
					contenuEmail += `• Dossier #${p.id_dossier} - ${p.numero_uc}\n`
					contenuEmail += `  Objet: ${p.objet}\n`
					contenuEmail += `  Entité: ${p.entite}\n`
					contenuEmail += `  Date de prélèvement: ${new Date(p.date_prelevement).toLocaleDateString('fr-FR')}\n\n`
				})
				
				// Envoyer l'email
				const mailOptions = {
					from: process.env.SMTP_FROM || 'archives@commune-marrakech.ma',
					to: correspondant.email,
					subject: 'Relance - Retour des dossiers prélevés',
					text: contenuEmail
				}
				
				console.log('Options email:', mailOptions)
				
				// En mode test, afficher le contenu au lieu d'envoyer
				if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
					console.log('=== MODE TEST - EMAIL SIMULÉ ===')
					console.log('Destinataire:', correspondant.email)
					console.log('Sujet:', mailOptions.subject)
					console.log('Contenu:')
					console.log(mailOptions.text)
					console.log('=== FIN EMAIL SIMULÉ ===')
					
					// Simuler un envoi réussi
					emailsEnvoyes.push(correspondant.email + ' (MODE TEST)')
				} else {
					const result = await transporter.sendMail(mailOptions)
					console.log('Email envoyé avec succès:', result.messageId)
					emailsEnvoyes.push(correspondant.email)
				}
				
				// Log de l'envoi
				await writeLog(req.originalUrl, req.session?.user?.username)
				
			} catch (emailError) {
				console.error('Erreur envoi email à', correspondant.email, ':', emailError)
				emailsEchoues.push(correspondant.email)
			}
		}
		
		// Préparer le message de résultat
		let messageResultat = `${emailsEnvoyes.length} email(s) de relance envoyé(s) avec succès.`
		if (emailsEchoues.length > 0) {
			messageResultat += ` ${emailsEchoues.length} email(s) ont échoué: ${emailsEchoues.join(', ')}`
		}
		
		// Recharger la page avec le message de résultat
		const [prelevementsUpdated] = await pool.query(`
			SELECT p.*, d.numero_uc, d.objet, e.nom_court AS entite, u.full_name AS nom_complet, u.email,
			       DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) AS date_retour_prevue,
			       DATEDIFF(CURDATE(), DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY)) AS jours_retard
			FROM prelevements p
			JOIN dossiers d ON d.id_dossier = p.id_dossier
			JOIN entites e ON e.id_entite = d.id_entite
			JOIN users u ON u.id = p.id_user
			WHERE p.statut = 'en_cours'
			  AND p.duree_prelevement IS NOT NULL
			  AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE()
			ORDER BY jours_retard DESC, p.date_prelevement ASC
		`)
		
		res.render('archiviste_communication_relance', { 
			title: 'Relance des prélèvements', 
			prelevements: prelevementsUpdated,
			success: messageResultat,
			messageRelance: messageRelance
		})
		
	} catch (err) { 
		console.error('=== ERREUR RELANCE ===')
		console.error('Erreur complète:', err)
		console.error('Stack trace:', err.stack)
		
		// Retourner une page d'erreur au lieu de next(err)
		try {
			const [prelevements] = await pool.query(`
				SELECT p.*, d.numero_uc, d.objet, e.nom_court AS entite, u.full_name AS nom_complet, u.email,
				       DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) AS date_retour_prevue,
				       DATEDIFF(CURDATE(), DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY)) AS jours_retard
				FROM prelevements p
				JOIN dossiers d ON d.id_dossier = p.id_dossier
				JOIN entites e ON e.id_entite = d.id_entite
				JOIN users u ON u.id = p.id_user
				WHERE p.statut = 'en_cours'
				  AND p.duree_prelevement IS NOT NULL
				  AND DATE_ADD(p.date_prelevement, INTERVAL p.duree_prelevement DAY) < CURDATE()
				ORDER BY jours_retard DESC, p.date_prelevement ASC
			`)
			
			res.render('archiviste_communication_relance', { 
				title: 'Relance des prélèvements', 
				prelevements: prelevements,
				error: 'Erreur lors de l\'envoi des relances: ' + err.message,
				messageRelance: req.body.message_relance || 'Bonjour,\n\nNous vous rappelons que vous avez prélevé le(s) dossier(s) suivant(s) et que ceux-ci doivent être retournés dans les plus brefs délais.\n\nMerci de votre collaboration.\n\nCordialement,\nL\'équipe des Archives'
			})
		} catch (renderError) {
			console.error('Erreur lors du rendu de la page d\'erreur:', renderError)
			res.status(500).send('Erreur serveur: ' + err.message)
		}
	}
})

export default router
