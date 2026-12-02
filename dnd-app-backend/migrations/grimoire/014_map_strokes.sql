-- Zeichnungen auf Karten (Backend 2.26.0): Freihand-Striche, Punkte als JSON [x1, y1, x2, y2, …] relativ zur Karte (0–1).
-- Jedes Mitglied darf malen und jeden Strich entfernen; „Alles löschen“ nur der DM.
CREATE TABLE IF NOT EXISTS `MapStrokes` (
  `id` varchar(255) NOT NULL,
  `mapId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `color` varchar(7) NOT NULL,
  `width` varchar(16) NOT NULL,
  `points` LONGTEXT NOT NULL,
  `creatorId` varchar(255) NULL DEFAULT NULL,
  `createdAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_map_strokes_map` (`mapId`),
  CONSTRAINT `fk_map_strokes_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_map_strokes_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
