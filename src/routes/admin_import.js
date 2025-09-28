import express from 'express'
import { requireRole } from './_middleware.js'

const router = express.Router()

// Page principale d'import pour les administrateurs
router.get('/admin/import', requireRole('Administrateur'), (req, res) => {
  res.render('admin_import', { title: 'Import' })
})

// Import salles d'archives pour administrateurs
router.get('/admin/import/salles', requireRole('Administrateur'), (req, res) => {
  res.render('admin_import_salles', { title: 'Importation de masse de salles d\'archives' })
})

router.post('/admin/import/salles', requireRole('Administrateur'), (req, res) => {
  // Placeholder for import logic
  res.render('admin_import_salles', { title: 'Importation de masse de salles d\'archives', ok: true })
})

router.get('/admin/import/sites', requireRole('Administrateur'), (req, res) => {
  res.render('admin_import_sites', { title: "Importation de masse de sites d'archivage" })
})

router.get('/admin/import/classes', requireRole('Administrateur'), (req, res) => {
  res.render('admin_import_classes', { title: 'Importation de masse de classes de dossiers' })
})

router.get('/admin/import/index-classes', requireRole('Administrateur'), (req, res) => {
  res.render('admin_import_index_classes', { title: 'Importation de masse des index des classes de dossiers' })
})

export default router









