-- LOGARCHIVES MySQL bootstrap
-- 1) Adjust password if desired, then run:
--    mysql -u root -p < scripts/setup_mysql.sql

CREATE DATABASE IF NOT EXISTS `archipel` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

CREATE USER IF NOT EXISTS 'archipel'@'localhost' IDENTIFIED BY 'Archipel!2025';
GRANT ALL PRIVILEGES ON `archipel`.* TO 'archipel'@'localhost';
FLUSH PRIVILEGES;

















