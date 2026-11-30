-- Spielvorlagen (Backend 2.20.0). Vorlagen gehören einem DM (creatorUsername) oder sind mitgeliefert (builtin = 1,
-- creatorUsername NULL, feste IDs "builtin-…", werden beim Start aus dnd-app-backend/templates/*.json eingespielt).
-- draft = aktueller Entwurf (JSON), veröffentlichte Stände stehen unveränderlich in TemplateVersions.
CREATE TABLE IF NOT EXISTS `Templates` (
  `id` varchar(64) NOT NULL,
  `creatorUsername` varchar(255) NULL DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `builtin` tinyint(1) NOT NULL DEFAULT 0,
  `system` varchar(100) NULL DEFAULT NULL,
  `draft` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL,
  `createdAt` BIGINT NOT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_templates_creator` (`creatorUsername`),
  CONSTRAINT `Templates_user_fk` FOREIGN KEY (`creatorUsername`) REFERENCES `Users` (`username`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Veröffentlichte Versionen (unveränderlich). Kampagnen nutzen eine feste Version.
CREATE TABLE IF NOT EXISTS `TemplateVersions` (
  `templateId` varchar(64) NOT NULL,
  `version` INT NOT NULL,
  `json` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `publishedAt` BIGINT NOT NULL,
  PRIMARY KEY (`templateId`, `version`),
  CONSTRAINT `TemplateVersions_template_fk` FOREIGN KEY (`templateId`) REFERENCES `Templates` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
