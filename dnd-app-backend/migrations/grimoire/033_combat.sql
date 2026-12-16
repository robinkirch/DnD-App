-- Kampf (Backend 3.39.0): höchstens einer je Kampagne, Teilnehmer = Markierungen der Karte. Größe von Spieler- und Monsterfiguren.
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS size varchar(20) NULL DEFAULT NULL;

CREATE TABLE IF NOT EXISTS `Combats` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `mapId` varchar(255) NOT NULL,
  `phase` varchar(16) NOT NULL DEFAULT 'initiative',
  `round` INT NOT NULL DEFAULT 1,
  `currentId` varchar(255) NULL DEFAULT NULL,
  `dice` varchar(40) NOT NULL DEFAULT '1d20',
  `startedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_combats_campaign` (`campaignId`),
  KEY `idx_combats_map` (`mapId`),
  CONSTRAINT `fk_combats_campaign` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_combats_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- `userId`: Spielerfigur (Trefferpunkte aus dem Bogen, `hp`/`hpMax` bleiben leer). `number`: Nummer bei gleichen Namen (nur für den DM).
CREATE TABLE IF NOT EXISTS `CombatParticipants` (
  `id` varchar(255) NOT NULL,
  `combatId` varchar(255) NOT NULL,
  `markerId` varchar(255) NOT NULL,
  `userId` varchar(255) NULL DEFAULT NULL,
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `number` INT NULL DEFAULT NULL,
  `side` varchar(16) NOT NULL DEFAULT 'foe',
  `initiative` DOUBLE NULL DEFAULT NULL,
  `bonus` DOUBLE NULL DEFAULT NULL,
  `rolled` tinyint(1) NOT NULL DEFAULT 0,
  `hp` INT NULL DEFAULT NULL,
  `hpMax` INT NULL DEFAULT NULL,
  `conditions` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL,
  `defeated` tinyint(1) NOT NULL DEFAULT 0,
  `sortOrder` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_combat_participants_marker` (`combatId`, `markerId`),
  KEY `idx_combat_participants_marker` (`markerId`),
  KEY `idx_combat_participants_user` (`userId`),
  CONSTRAINT `fk_combat_participants_combat` FOREIGN KEY (`combatId`) REFERENCES `Combats` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_combat_participants_marker` FOREIGN KEY (`markerId`) REFERENCES `MapMarkers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_combat_participants_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
