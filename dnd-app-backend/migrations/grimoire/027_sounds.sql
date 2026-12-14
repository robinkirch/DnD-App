-- Soundboard und Geräuschquellen auf Karten (Backend 3.30.0). Dateien liegen unter UPLOAD_DIR/sounds, in der DB nur der Schlüssel.
CREATE TABLE IF NOT EXISTS `CampaignSounds` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `fileKey` varchar(255) NOT NULL,
  `mime` varchar(40) NOT NULL,
  `sizeBytes` INT NOT NULL,
  `durationMs` INT NULL DEFAULT NULL,
  `volume` DOUBLE NOT NULL DEFAULT 0.8,
  `loopDefault` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_campaign_sounds_campaign` (`campaignId`),
  CONSTRAINT `fk_campaign_sounds_campaign` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Für alle abgespielte Sounds ohne Ort (Soundboard).
CREATE TABLE IF NOT EXISTS `SoundPlaybacks` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `soundId` varchar(255) NOT NULL,
  `looping` tinyint(1) NOT NULL DEFAULT 0,
  `volume` DOUBLE NOT NULL DEFAULT 0.8,
  `startedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sound_playbacks_campaign` (`campaignId`),
  CONSTRAINT `fk_sound_playbacks_sound` FOREIGN KEY (`soundId`) REFERENCES `CampaignSounds` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Geräuschquellen auf einer Karte: Position (0–1), Reichweite als Anteil der Kartenbreite, läuft seit `startedAt`.
CREATE TABLE IF NOT EXISTS `MapSoundEmitters` (
  `id` varchar(255) NOT NULL,
  `mapId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `soundId` varchar(255) NOT NULL,
  `x` DOUBLE NOT NULL,
  `y` DOUBLE NOT NULL,
  `label` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL,
  `radius` DOUBLE NOT NULL DEFAULT 0.25,
  `volume` DOUBLE NOT NULL DEFAULT 0.8,
  `looping` tinyint(1) NOT NULL DEFAULT 1,
  `playing` tinyint(1) NOT NULL DEFAULT 0,
  `startedAt` BIGINT NULL DEFAULT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_map_sound_emitters_map` (`mapId`),
  KEY `idx_map_sound_emitters_campaign` (`campaignId`),
  CONSTRAINT `fk_map_sound_emitters_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_map_sound_emitters_sound` FOREIGN KEY (`soundId`) REFERENCES `CampaignSounds` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
