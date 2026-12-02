-- Karten einer Kampagne (Backend 2.22.0): Bilder, Markierungen (Stempel) und Präsenz.
-- Einstellungen je Kampagne (hervorgehobene Karte, erlaubte Stempel für Spieler) als JSON.
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS mapSettings LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL;

CREATE TABLE IF NOT EXISTS `Maps` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `name` varchar(100) NOT NULL,
  `imageKey` varchar(255) NULL DEFAULT NULL,
  `hidden` tinyint(1) NOT NULL DEFAULT 0,
  `sortOrder` INT NOT NULL DEFAULT 0,
  `createdAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_maps_campaign` (`campaignId`),
  CONSTRAINT `fk_maps_campaign` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Position relativ zur Karte (0–1). Verweis wie im Protokoll (refType/refId), zusätzlich Questbretter.
CREATE TABLE IF NOT EXISTS `MapMarkers` (
  `id` varchar(255) NOT NULL,
  `mapId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `type` varchar(32) NOT NULL,
  `x` DOUBLE NOT NULL,
  `y` DOUBLE NOT NULL,
  `label` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL,
  `color` varchar(7) NULL DEFAULT NULL,
  `refType` varchar(32) NULL DEFAULT NULL,
  `refId` varchar(255) NULL DEFAULT NULL,
  `visibility` ENUM('all','dm') NOT NULL DEFAULT 'all',
  `creatorId` varchar(255) NULL DEFAULT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_map_markers_map` (`mapId`),
  CONSTRAINT `fk_map_markers_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_map_markers_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Wer gerade welche Karte ansieht (ein Eintrag je Spieler der Kampagne, seenAt in Sekunden).
CREATE TABLE IF NOT EXISTS `MapPresence` (
  `userId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `mapId` varchar(255) NOT NULL,
  `seenAt` BIGINT NOT NULL,
  PRIMARY KEY (`userId`),
  KEY `idx_map_presence_campaign` (`campaignId`),
  CONSTRAINT `fk_map_presence_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_map_presence_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
