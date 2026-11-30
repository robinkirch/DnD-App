-- Spielvorlagen in der Grimoire-DB (Backend 2.20.0).
-- Kampagne: Vorlage + feste Version + Einstellungen (Freigabe beim Aufstieg, TP-Modus, laufende Prüfphase).
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS templateId varchar(64) NULL DEFAULT NULL;
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS templateVersion INT NULL DEFAULT NULL;
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS templateSettings LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL;
-- Bestehende Kampagnen: D&D 5e (mitgelieferte Vorlage, Version 1)
UPDATE Campaigns SET templateId = 'builtin-dnd5e', templateVersion = 1 WHERE templateId IS NULL;

-- Ausrüstungsplatz eines Items (nur im Hauptinventar des Besitzers wirksam; Verschieben setzt ihn zurück)
ALTER TABLE InventoryItems ADD COLUMN IF NOT EXISTS equipSlot varchar(64) NULL DEFAULT NULL;

-- Charakter je Kampagne und Spieler (Users.id ist kampagnenbezogen). data = Eingaben als JSON.
CREATE TABLE IF NOT EXISTS `Characters` (
  `userId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `templateVersion` INT NULL DEFAULT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`userId`),
  KEY `idx_characters_campaign` (`campaignId`),
  CONSTRAINT `fk_characters_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Systemwerte eines Grimoire-Items je Vorlage (Platz, Modifikatoren, Aktionen, Felder)
CREATE TABLE IF NOT EXISTS `RecipeTemplateData` (
  `recipeId` varchar(255) NOT NULL,
  `templateId` varchar(64) NOT NULL,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`recipeId`, `templateId`),
  CONSTRAINT `fk_recipe_template_data_recipe` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Ausnahmen je Kampagne (überschreiben die Systemwerte feldweise)
CREATE TABLE IF NOT EXISTS `CampaignItemOverrides` (
  `campaignId` varchar(255) NOT NULL,
  `recipeId` varchar(255) NOT NULL,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`campaignId`, `recipeId`),
  CONSTRAINT `fk_item_overrides_campaign` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_item_overrides_recipe` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Zauber je Vorlage, vom Importer aus dem JSON-Block der Vorlage gefüllt (source = template).
-- Eigene Zauber (source = custom) kommen später; der Importer fasst sie nie an.
CREATE TABLE IF NOT EXISTS `Spells` (
  `templateId` varchar(64) NOT NULL,
  `spellKey` varchar(64) NOT NULL,
  `label` varchar(255) NOT NULL,
  `source` ENUM('template','custom') NOT NULL DEFAULT 'template',
  `removedFromTemplate` tinyint(1) NOT NULL DEFAULT 0,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`templateId`, `spellKey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Welche Vorlagenversion zuletzt importiert wurde (je Vorlage)
CREATE TABLE IF NOT EXISTS `SpellImports` (
  `templateId` varchar(64) NOT NULL,
  `version` INT NOT NULL,
  `importedAt` BIGINT NOT NULL,
  PRIMARY KEY (`templateId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

-- Würfe (Server würfelt). hidden = verdeckt (nur DM und Würfelnder), sonst zusätzlich im Kampagnenprotokoll.
CREATE TABLE IF NOT EXISTS `Rolls` (
  `id` varchar(64) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `characterUserId` varchar(255) NULL DEFAULT NULL,
  `label` varchar(255) NOT NULL,
  `dice` varchar(255) NOT NULL,
  `total` INT NOT NULL,
  `outcome` varchar(255) NULL DEFAULT NULL,
  `tone` varchar(20) NULL DEFAULT NULL,
  `detail` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL,
  `hidden` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_rolls_campaign_time` (`campaignId`, `createdAt`),
  CONSTRAINT `fk_rolls_campaign` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rolls_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
