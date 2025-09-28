import pool from '../db/pool.js'

/**
 * Enregistre un accès dans l'historique
 * @param {string} url - L'URL de la page accédée
 * @param {string} operateur - L'utilisateur connecté
 */
export async function writeLog (url, operateur) {
	try {
		// Validation des paramètres
		if (!url || !operateur) {
			console.error('writeLog: paramètres manquants', { url, operateur })
			return
		}
		
		// Validation de la date (éviter les dates futures ou trop anciennes)
		const now = new Date()
		const currentYear = now.getFullYear()
		if (currentYear < 2020 || currentYear > 2030) {
			console.error('writeLog: date système incorrecte', { currentYear, now })
			return
		}
		
		// Enregistrer l'accès avec la nouvelle structure simplifiée
		await pool.query(
			'INSERT INTO logs (url, date, operateur) VALUES (?, NOW(), ?)', 
			[url, operateur]
		)
	} catch (e) {
		// eslint-disable-next-line no-console
		console.error('log error', e?.message || e)
	}
}
