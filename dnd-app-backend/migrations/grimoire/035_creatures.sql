-- Monstersammlung des Grimoires (Backend 3.41.0), nur für DMs. `data` = Wertekasten als JSON (`CreatureValues` ohne Name, Name für Spieler, Größe).
CREATE TABLE IF NOT EXISTS `Creatures` (
  `id` varchar(255) NOT NULL,
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `alias` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL,
  `size` varchar(20) NULL DEFAULT NULL,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `imageKey` varchar(255) NULL DEFAULT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_creatures_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Eigene Trefferpunkte einer Monsterfigur (z. B. schnelle Figur ohne Eintrag in der Sammlung)
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS hitPoints INT NULL DEFAULT NULL;
