-- MySQL dump 10.13  Distrib 8.0.43, for Win64 (x86_64)
--
-- Host: localhost    Database: logarchives
-- ------------------------------------------------------
-- Server version	8.0.43

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Current Database: `logarchives`
--

CREATE DATABASE /*!32312 IF NOT EXISTS*/ `logarchives` /*!40100 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci */ /*!80016 DEFAULT ENCRYPTION='N' */;

USE `logarchives`;

--
-- Table structure for table `classe_documents`
--

DROP TABLE IF EXISTS `classe_documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `classe_documents` (
  `id_document` int NOT NULL AUTO_INCREMENT,
  `id_classe` int NOT NULL,
  `intitule_document` varchar(255) NOT NULL,
  `est_inclus` tinyint(1) NOT NULL DEFAULT '0',
  `fichier_associe` varchar(512) DEFAULT NULL,
  PRIMARY KEY (`id_document`),
  UNIQUE KEY `uniq_doc_title` (`id_classe`,`intitule_document`),
  CONSTRAINT `fk_doc_classe` FOREIGN KEY (`id_classe`) REFERENCES `classes_dossiers` (`id_classe`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `classe_documents`
--

LOCK TABLES `classe_documents` WRITE;
/*!40000 ALTER TABLE `classe_documents` DISABLE KEYS */;
INSERT INTO `classe_documents` VALUES (1,4,'Dossier administratif',0,NULL),(2,4,'Dossier technique',0,NULL),(3,4,'Offre technique',0,NULL),(4,4,'Offre financière',0,NULL),(5,5,'PV commission ouverture des plis',0,NULL);
/*!40000 ALTER TABLE `classe_documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `classes_dossiers`
--

DROP TABLE IF EXISTS `classes_dossiers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `classes_dossiers` (
  `id_classe` int NOT NULL AUTO_INCREMENT,
  `code_classe` varchar(64) NOT NULL,
  `intitule` varchar(255) NOT NULL,
  `id_entite` int NOT NULL,
  `reference_texte_legal` varchar(255) DEFAULT NULL,
  `duree_conservation` int NOT NULL,
  `sort_final` enum('C','E') NOT NULL,
  PRIMARY KEY (`id_classe`),
  UNIQUE KEY `uniq_entite_code` (`id_entite`,`code_classe`),
  CONSTRAINT `fk_cd_entite` FOREIGN KEY (`id_entite`) REFERENCES `entites` (`id_entite`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `classes_dossiers`
--

LOCK TABLES `classes_dossiers` WRITE;
/*!40000 ALTER TABLE `classes_dossiers` DISABLE KEYS */;
INSERT INTO `classes_dossiers` VALUES (1,'2500','Pièces comptables (factures, bons de livraison, quittances, bordereaux, tickets, etc.)',1,'Code de commerce',10,'E'),(2,'2700','Fiscalité',2,NULL,15,'E'),(3,'2200','Dossier d\'appel d\'offres non retenu',1,'Décret n° 2-12-349 relatif aux marchés publics',5,'E'),(4,'2100','Dossier d\'appel d\'offre (candidat retenu)',1,'Décret n° 2-12-349 relatif aux marchés publics',10,'E'),(5,'2110','Contrat de marché signé',1,'Décret n° 2-12-349 relatif aux marchés publics',12,'E'),(6,'2120','Avenant au contrat de marché',1,'Décret n° 2-12-349 relatif aux marchés publics',12,'E');
/*!40000 ALTER TABLE `classes_dossiers` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `documents`
--

DROP TABLE IF EXISTS `documents`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `documents` (
  `id_document` int NOT NULL AUTO_INCREMENT,
  `id_dossier` int NOT NULL,
  `intitule_document` varchar(255) NOT NULL,
  `fichier_associe` varchar(512) DEFAULT NULL,
  PRIMARY KEY (`id_document`),
  KEY `idx_doc_dossier` (`id_dossier`),
  CONSTRAINT `fk_doc_dossier` FOREIGN KEY (`id_dossier`) REFERENCES `dossiers` (`id_dossier`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `documents`
--

LOCK TABLES `documents` WRITE;
/*!40000 ALTER TABLE `documents` DISABLE KEYS */;
INSERT INTO `documents` VALUES (1,1,'Ordre de service','ordredeservicedecommencerlestravaux.pdf'),(2,1,'Notification de l\'approbation du marché',NULL),(3,1,'Cahier de Prescriptions Spéciales légalisé','cpsAO341UH2-2020.pdf'),(4,1,'Acte d\'engagement','Acte-dengagement-1.pdf');
/*!40000 ALTER TABLE `documents` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `dossiers`
--

DROP TABLE IF EXISTS `dossiers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `dossiers` (
  `id_dossier` int NOT NULL AUTO_INCREMENT,
  `numero_uc` varchar(64) NOT NULL,
  `objet` varchar(255) NOT NULL,
  `id_entite` int NOT NULL,
  `id_classe` int NOT NULL,
  `id_site` int DEFAULT NULL,
  `annee_debut` int NOT NULL,
  `annee_fin` int NOT NULL,
  `date_creation` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `date_communicabilite` date DEFAULT NULL,
  `date_elimination` date DEFAULT NULL,
  `statut` varchar(3) NOT NULL DEFAULT 'VER',
  `operateur` varchar(128) NOT NULL,
  `exemplaire` char(1) NOT NULL DEFAULT 'P',
  PRIMARY KEY (`id_dossier`),
  KEY `idx_dos_entite` (`id_entite`),
  KEY `idx_dos_classe` (`id_classe`),
  KEY `idx_dos_site` (`id_site`),
  CONSTRAINT `fk_dos_classe` FOREIGN KEY (`id_classe`) REFERENCES `classes_dossiers` (`id_classe`) ON DELETE RESTRICT,
  CONSTRAINT `fk_dos_entite` FOREIGN KEY (`id_entite`) REFERENCES `entites` (`id_entite`) ON DELETE RESTRICT,
  CONSTRAINT `fk_dos_site` FOREIGN KEY (`id_site`) REFERENCES `sites` (`id_site`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=11 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `dossiers`
--

LOCK TABLES `dossiers` WRITE;
/*!40000 ALTER TABLE `dossiers` DISABLE KEYS */;
INSERT INTO `dossiers` VALUES (1,'1','Contrat de marché No 2025/001',1,5,NULL,2024,2024,'2025-09-06 21:13:14',NULL,'2037-12-31','POS','bachr','S'),(3,'1','Contrat de marché No 2025/002',1,5,NULL,2024,2025,'2025-09-06 21:30:30',NULL,'2038-12-31','POS','bachr','S'),(4,'1','Contrat de marché No 2025/003',1,5,NULL,2025,2025,'2025-09-06 21:38:11','2025-09-08','2038-12-31','POS','bachr','P'),(5,'1','Contrat de marché No 2023/001',1,5,NULL,2023,2023,'2025-09-06 21:45:18',NULL,'2036-12-31','PRE','bachr','P'),(6,'2','Contrat de marché No 2024/001',1,5,NULL,2024,2024,'2025-09-06 22:11:12',NULL,'2037-12-31','VER','bachr','P'),(7,'3','Dossier d\'AO No 2023/001 soumis par TGCC',1,4,NULL,2023,2023,'2025-09-07 14:15:57',NULL,'2034-12-31','PRE','bachr','P'),(8,'4','Contrat de marché No 2021/001',1,6,NULL,2021,2021,'2025-09-07 19:24:49',NULL,'2034-12-31','POS','bachr','P'),(9,'5','Contrat de marché No 2010/001',1,5,NULL,2010,2011,'2025-09-09 13:16:34',NULL,'2024-12-31','POS','bachr','P'),(10,'5','Contrat de marché No 2009/002',1,5,NULL,2009,2010,'2025-09-09 13:17:32',NULL,'2023-12-31','POS','bachr','P');
/*!40000 ALTER TABLE `dossiers` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `eliminations`
--

DROP TABLE IF EXISTS `eliminations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `eliminations` (
  `id_elimination` int NOT NULL AUTO_INCREMENT,
  `id_dossier` int NOT NULL,
  `numero_uc` varchar(64) NOT NULL,
  `objet` varchar(255) NOT NULL,
  `id_entite` int NOT NULL,
  `id_classe` int NOT NULL,
  `id_site` int DEFAULT NULL,
  `annee_debut` int NOT NULL,
  `annee_fin` int NOT NULL,
  `date_creation` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `date_communicabilite` date DEFAULT NULL,
  `date_elimination` date DEFAULT NULL,
  `statut` varchar(3) NOT NULL DEFAULT 'VER',
  `operateur` varchar(128) NOT NULL,
  `exemplaire` char(1) NOT NULL DEFAULT 'P',
  `a_eliminer` enum('OUI','NON') NOT NULL DEFAULT 'NON',
  PRIMARY KEY (`id_elimination`),
  KEY `idx_dos_entite` (`id_entite`),
  KEY `idx_dos_classe` (`id_classe`),
  KEY `idx_dos_site` (`id_site`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `eliminations`
--

LOCK TABLES `eliminations` WRITE;
/*!40000 ALTER TABLE `eliminations` DISABLE KEYS */;
INSERT INTO `eliminations` VALUES (1,9,'','',0,0,NULL,0,0,'2025-09-09 13:43:36',NULL,NULL,'VER','','P','NON'),(2,10,'','',0,0,NULL,0,0,'2025-09-09 13:43:36',NULL,NULL,'VER','','P','NON');
/*!40000 ALTER TABLE `eliminations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `entites`
--

DROP TABLE IF EXISTS `entites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `entites` (
  `id_entite` int NOT NULL AUTO_INCREMENT,
  `nom_court` varchar(20) NOT NULL,
  `nom_long` varchar(128) NOT NULL,
  `description` varchar(128) DEFAULT NULL,
  PRIMARY KEY (`id_entite`),
  UNIQUE KEY `uniq_nom_court` (`nom_court`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `entites`
--

LOCK TABLES `entites` WRITE;
/*!40000 ALTER TABLE `entites` DISABLE KEYS */;
INSERT INTO `entites` VALUES (1,'SERACHATS','Service des Achats','Services des achats'),(2,'SERCOMPTA','Service Comptabilité','Service de la comptabilité'),(3,'SERCONT','Service du Contentieux','Service du contentieux'),(4,'SERCOM','Service de la Communication','service de la communication'),(5,'SERRESEAU','Service Réseau','Service réseau'),(6,'SERSYSTEME','Service Systèmes','Service systèmes'),(7,'SERMAINT','Service Maintenance SI','Service maintenance des systèmes d\'information'),(8,'SECGEN','Secrétariat Général','Secrétariat général'),(9,'BO','Bureau d\'Ordre','Bureau d\'ordre');
/*!40000 ALTER TABLE `entites` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `logs`
--

DROP TABLE IF EXISTS `logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `logs` (
  `id` int NOT NULL AUTO_INCREMENT,
  `date` datetime NOT NULL,
  `operation` enum('ajout','consultation','modification','suppression') NOT NULL,
  `nom_table` varchar(128) NOT NULL,
  `id_table` int DEFAULT NULL,
  `operateur` varchar(128) NOT NULL,
  `url` varchar(512) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=46 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `logs`
--

LOCK TABLES `logs` WRITE;
/*!40000 ALTER TABLE `logs` DISABLE KEYS */;
INSERT INTO `logs` VALUES (1,'2025-09-06 09:36:22','ajout','entites',9,'admin','/entities/new'),(2,'2025-09-06 09:56:44','modification','sites',2,'admin','/sites/2/edit'),(3,'2025-09-06 09:57:45','ajout','sites',3,'admin','/sites/new'),(4,'2025-09-06 09:58:25','modification','sites',3,'admin','/sites/3/edit'),(5,'2025-09-06 09:58:52','suppression','sites',3,'admin','/sites/3/delete'),(6,'2025-09-06 10:07:52','ajout','users',8,'admin','/users/new'),(7,'2025-09-06 10:08:04','consultation','users',7,'admin','/users/7/edit'),(8,'2025-09-06 10:08:21','modification','users',7,'admin','/users/7/edit'),(9,'2025-09-06 10:08:31','suppression','users',8,'admin','/users/8/delete'),(10,'2025-09-06 10:09:23','consultation','users',7,'admin','/users/7/edit'),(11,'2025-09-06 10:10:39','suppression','users',7,'admin','/users/7/delete'),(12,'2025-09-06 10:30:26','consultation','users',4,'admin','/users/4/edit'),(13,'2025-09-06 10:35:18','consultation','users',6,'admin','/users/6/edit'),(14,'2025-09-06 10:37:14','consultation','users',6,'admin','/users/6/edit'),(15,'2025-09-06 10:39:05','consultation','users',5,'admin','/users/5/edit'),(16,'2025-09-06 10:40:13','ajout','users',9,'admin','/users/new'),(17,'2025-09-06 10:42:29','ajout','users',10,'admin','/users/new'),(18,'2025-09-06 19:43:31','consultation','classes_dossiers',5,'test2','/classes/5/edit'),(19,'2025-09-06 19:43:40','modification','classes_dossiers',5,'test2','/classes/5/edit'),(20,'2025-09-06 19:44:45','consultation','classe_documents',5,'test2','/classes/5/checklist'),(21,'2025-09-06 19:44:48','consultation','classe_documents',5,'test2','/classes/5/checklist/new'),(22,'2025-09-06 19:45:19','ajout','classe_documents',NULL,'test2','/classes/5/checklist/new'),(23,'2025-09-06 19:45:19','consultation','classe_documents',5,'test2','/classes/5/checklist'),(24,'2025-09-06 21:13:14','ajout','dossiers',1,'bachr','/archiviste/dossiers/new'),(25,'2025-09-06 21:30:30','ajout','dossiers',3,'bachr','/archiviste/dossiers/new'),(26,'2025-09-06 21:38:11','ajout','dossiers',4,'bachr','/archiviste/dossiers/new'),(27,'2025-09-06 21:45:18','ajout','dossiers',5,'bachr','/archiviste/dossiers/new'),(28,'2025-09-06 22:11:12','ajout','dossiers',6,'bachr','/archiviste/dossiers/new'),(29,'2025-09-06 22:19:52','consultation','dossiers',4,'bachr','/archiviste/dossiers/4/edit'),(30,'2025-09-06 22:20:36','modification','dossiers',4,'bachr','/archiviste/dossiers/4/edit'),(31,'2025-09-06 22:20:49','consultation','dossiers',3,'bachr','/archiviste/dossiers/3/edit'),(32,'2025-09-06 22:21:01','modification','dossiers',3,'bachr','/archiviste/dossiers/3/edit'),(33,'2025-09-06 22:21:21','consultation','dossiers',1,'bachr','/archiviste/dossiers/1/edit'),(34,'2025-09-06 22:21:27','modification','dossiers',1,'bachr','/archiviste/dossiers/1/edit'),(35,'2025-09-07 14:15:57','ajout','dossiers',7,'bachr','/archiviste/dossiers/new'),(36,'2025-09-07 17:28:50','ajout','reservations',4,'idrissi','/archiviste/recherche/reserver'),(37,'2025-09-07 17:30:51','ajout','reservations',5,'idrissi','/archiviste/recherche/reserver'),(38,'2025-09-07 17:31:56','ajout','reservations',3,'idrissi','/archiviste/recherche/reserver'),(39,'2025-09-07 17:31:56','ajout','reservations',1,'idrissi','/archiviste/recherche/reserver'),(40,'2025-09-07 19:24:49','ajout','dossiers',8,'bachr','/archiviste/dossiers/new'),(41,'2025-09-08 13:28:48','ajout','reservations',7,'idrissi','/archiviste/recherche/reserver'),(42,'2025-09-08 23:24:00','modification','users',1,'admin','/users/1/reset_password'),(43,'2025-09-08 23:30:40','modification','users',10,'admin','/users/10/edit'),(44,'2025-09-09 13:16:34','ajout','dossiers',9,'bachr','/archiviste/dossiers/new'),(45,'2025-09-09 13:17:32','ajout','dossiers',10,'bachr','/archiviste/dossiers/new');
/*!40000 ALTER TABLE `logs` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `positions`
--

DROP TABLE IF EXISTS `positions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `positions` (
  `id_position` int NOT NULL AUTO_INCREMENT,
  `numero_uc` varchar(64) NOT NULL,
  `id_site` int NOT NULL,
  `numero_rangee` int NOT NULL,
  `numero_travee` int NOT NULL,
  `numero_tablette` int NOT NULL,
  PRIMARY KEY (`id_position`),
  UNIQUE KEY `uniq_uc_site_loc` (`numero_uc`,`id_site`,`numero_rangee`,`numero_travee`,`numero_tablette`),
  KEY `idx_pos_uc` (`numero_uc`),
  KEY `idx_pos_site` (`id_site`),
  CONSTRAINT `fk_pos_site` FOREIGN KEY (`id_site`) REFERENCES `sites` (`id_site`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `positions`
--

LOCK TABLES `positions` WRITE;
/*!40000 ALTER TABLE `positions` DISABLE KEYS */;
INSERT INTO `positions` VALUES (1,'1',1,1,1,5),(3,'1',1,1,2,3),(2,'2',1,1,2,3);
/*!40000 ALTER TABLE `positions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `prelevements`
--

DROP TABLE IF EXISTS `prelevements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `prelevements` (
  `id_prelevement` int NOT NULL AUTO_INCREMENT,
  `id_reservation` int NOT NULL,
  `id_dossier` int NOT NULL,
  `id_user` int NOT NULL,
  `date_prelevement` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `date_reintegration` date DEFAULT NULL,
  `id_archiviste` int DEFAULT NULL,
  `statut` enum('en_cours','reintegre','annule') NOT NULL DEFAULT 'en_cours',
  PRIMARY KEY (`id_prelevement`),
  KEY `fk_pr_dossier` (`id_dossier`),
  KEY `fk_pr_user` (`id_user`),
  CONSTRAINT `fk_pr_dossier` FOREIGN KEY (`id_dossier`) REFERENCES `dossiers` (`id_dossier`) ON DELETE CASCADE,
  CONSTRAINT `fk_pr_user` FOREIGN KEY (`id_user`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `prelevements`
--

LOCK TABLES `prelevements` WRITE;
/*!40000 ALTER TABLE `prelevements` DISABLE KEYS */;
INSERT INTO `prelevements` VALUES (1,2,5,4,'2025-09-08 20:13:55','2025-09-08',NULL,'reintegre'),(2,5,7,4,'2025-09-08 23:20:30',NULL,NULL,'en_cours');
/*!40000 ALTER TABLE `prelevements` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `reservations`
--

DROP TABLE IF EXISTS `reservations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `reservations` (
  `id_reservation` int NOT NULL AUTO_INCREMENT,
  `id_dossier` int NOT NULL,
  `id_user` int NOT NULL,
  `date_reservation` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `id_valideur` int DEFAULT NULL,
  `date_validation` date DEFAULT NULL,
  `statut` enum('en_cours','validee','annulee','prelevee') NOT NULL DEFAULT 'en_cours',
  `commentaire` varchar(64) DEFAULT NULL,
  PRIMARY KEY (`id_reservation`),
  KEY `fk_res_dossier` (`id_dossier`),
  KEY `fk_res_user` (`id_user`),
  CONSTRAINT `fk_res_dossier` FOREIGN KEY (`id_dossier`) REFERENCES `dossiers` (`id_dossier`) ON DELETE CASCADE,
  CONSTRAINT `fk_res_user` FOREIGN KEY (`id_user`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `reservations`
--

LOCK TABLES `reservations` WRITE;
/*!40000 ALTER TABLE `reservations` DISABLE KEYS */;
INSERT INTO `reservations` VALUES (1,4,4,'2025-09-07 17:28:51',NULL,NULL,'annulee','test'),(2,5,4,'2025-09-07 17:30:51',NULL,NULL,'prelevee','demandé par Houda'),(4,1,4,'2025-09-07 17:31:56',5,'2025-09-08','validee','demandé par le Directeur'),(5,7,4,'2025-09-08 13:28:49',5,'2025-09-08','prelevee','test 2');
/*!40000 ALTER TABLE `reservations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `sites`
--

DROP TABLE IF EXISTS `sites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sites` (
  `id_site` int NOT NULL AUTO_INCREMENT,
  `nom_site` varchar(128) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `nb_rangees` int NOT NULL DEFAULT '0',
  `nb_travees` int NOT NULL DEFAULT '0',
  `nb_tablettes` int NOT NULL DEFAULT '0',
  `capacite` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id_site`),
  UNIQUE KEY `uniq_nom_site` (`nom_site`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sites`
--

LOCK TABLES `sites` WRITE;
/*!40000 ALTER TABLE `sites` DISABLE KEYS */;
INSERT INTO `sites` VALUES (1,'Site du siège','Site dans le bâtiment central',5,10,6,10),(2,'Annexe QYM','Dépôt à Quartier Yaacoub el Mansour - Marrakech',10,10,5,10);
/*!40000 ALTER TABLE `sites` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `uc_positions`
--

DROP TABLE IF EXISTS `uc_positions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `uc_positions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `numero_uc` varchar(64) NOT NULL,
  `id_site` int NOT NULL,
  `rangee` int NOT NULL,
  `travee` int NOT NULL,
  `tablette` int NOT NULL,
  `date_positionnement` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_uc` (`numero_uc`),
  KEY `idx_site_loc` (`id_site`,`rangee`,`travee`,`tablette`),
  CONSTRAINT `fk_ucpos_site` FOREIGN KEY (`id_site`) REFERENCES `sites` (`id_site`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `uc_positions`
--

LOCK TABLES `uc_positions` WRITE;
/*!40000 ALTER TABLE `uc_positions` DISABLE KEYS */;
INSERT INTO `uc_positions` VALUES (1,'1',1,1,2,3,'2025-09-08 09:59:19'),(3,'4',2,2,2,2,'2025-09-08 10:28:19'),(4,'3',1,1,2,3,'2025-09-08 13:27:44'),(5,'5',1,1,2,3,'2025-09-09 13:41:22');
/*!40000 ALTER TABLE `uc_positions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_entites`
--

DROP TABLE IF EXISTS `user_entites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_entites` (
  `user_id` int NOT NULL,
  `entite_id` int NOT NULL,
  PRIMARY KEY (`user_id`,`entite_id`),
  KEY `fk_ue_entite` (`entite_id`),
  CONSTRAINT `fk_ue_entite` FOREIGN KEY (`entite_id`) REFERENCES `entites` (`id_entite`) ON DELETE CASCADE,
  CONSTRAINT `fk_ue_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_entites`
--

LOCK TABLES `user_entites` WRITE;
/*!40000 ALTER TABLE `user_entites` DISABLE KEYS */;
INSERT INTO `user_entites` VALUES (4,1),(5,1),(5,2),(3,5),(9,5),(3,6),(9,6),(3,7),(9,7);
/*!40000 ALTER TABLE `user_entites` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `user_groups`
--

DROP TABLE IF EXISTS `user_groups`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_groups` (
  `user_id` int NOT NULL,
  `group_name` enum('Administrateur','Archiviste','Responsable administratif','Correspondant archives') NOT NULL,
  PRIMARY KEY (`user_id`,`group_name`),
  CONSTRAINT `fk_ug_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_groups`
--

LOCK TABLES `user_groups` WRITE;
/*!40000 ALTER TABLE `user_groups` DISABLE KEYS */;
INSERT INTO `user_groups` VALUES (1,'Administrateur'),(2,'Archiviste'),(3,'Responsable administratif'),(4,'Correspondant archives'),(5,'Responsable administratif'),(6,'Administrateur'),(6,'Archiviste'),(9,'Correspondant archives'),(10,'Administrateur');
/*!40000 ALTER TABLE `user_groups` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `username` varchar(64) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `full_name` varchar(128) DEFAULT NULL,
  `actif` tinyint(1) NOT NULL DEFAULT '1',
  `group_name` enum('Administrateur','Archiviste','Responsable administratif','Correspondant archives') NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB AUTO_INCREMENT=11 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `users`
--

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,'admin','$2b$10$1Thalglss/wloMZZZzxeoekHIEfZxvu9PludVxk.pkfm5Iw2QciTS','Administrateur',1,'Administrateur'),(2,'bachr','$2b$10$WojOWdwjUKB/p6wfspuQueBm0RY9i81xNb4xmbn.v70/ebsJ/ro5i','Ahmed Bachr',1,'Archiviste'),(3,'hamala','$2b$10$17NbS7CpzsBWoAHl8VkUNOK6NuOKUC7fWdb691KU1PzxFVG2MwNyu','Hassan Hamala',1,'Responsable administratif'),(4,'idrissi','$2b$10$q6I3pNToyeIajuzFOgY1heIZKwQ/DuSuUaGGeTxkPC4AWmw0X0GfK','Driss Idrissi',1,'Correspondant archives'),(5,'marrakchi','$2b$10$HIWPVJWDeslTdTCo0q2wqemCL25abl0SeEQD8zUk7RD6rUlikDR66','Marwa Marrakchi',1,'Responsable administratif'),(6,'superadmin','$2b$10$p8RQCKx1URSimZFjl2zOO.Levf.FHRZPzxFjY4Cy3x71WfS6e1zaW','Super administrateur',1,'Administrateur'),(9,'test1','$2b$10$fuHFY0bmonly5QmoJmALguTIOBGxf6WHUqz9yYkOtSa9ubhJTtOka','test no 01',1,'Correspondant archives'),(10,'test2','$2b$10$nKOFP094IymjPhi.DUL5xOxMGb4nqvxwPIUkgHSQpxw92.WeYsrfu','test  02',0,'Administrateur');
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping events for database 'logarchives'
--

--
-- Dumping routines for database 'logarchives'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2025-09-10 14:16:25
