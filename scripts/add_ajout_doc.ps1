# Script PowerShell pour ajouter la colonne ajout_doc à la table users
$password = Read-Host "Entrez le mot de passe MySQL" -AsSecureString
$plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($password))

$sql = @"
-- Vérifier si la colonne existe et l'ajouter si nécessaire
SET @sql = (
    SELECT IF(
        (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS 
         WHERE TABLE_SCHEMA = 'archipel' 
         AND TABLE_NAME = 'users' 
         AND COLUMN_NAME = 'ajout_doc') = 0,
        'ALTER TABLE users ADD COLUMN ajout_doc TINYINT(1) DEFAULT 0 AFTER voir_doc',
        'SELECT "La colonne ajout_doc existe déjà"'
    )
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Afficher la structure de la table pour vérification
DESCRIBE users;
"@

$sql | mysql -u root -p$plainPassword archipel
