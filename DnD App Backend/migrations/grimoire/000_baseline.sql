-- @covers-up-to: 004
-- Basis-Schema einer Grimoire-DB = Stand nach den Migrationen 001–004 (Live-DB 2026-11-12, MariaDB 10.6).
-- Bestehende DBs: alle Statements sind No-Ops (IF NOT EXISTS / INSERT IGNORE).
-- Neue DBs: legt das Schema an; 001–004 werden dann als erledigt markiert (siehe @covers-up-to).
-- Reihenfolge beachtet die Fremdschlüssel.

CREATE TABLE IF NOT EXISTS `Users` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `username` varchar(255) NOT NULL,
  `characterName` varchar(255) DEFAULT NULL,
  `isDM` tinyint(1) DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `campaignId` (`campaignId`,`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Campaigns` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `image` text DEFAULT NULL,
  `inventorySettings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `userPermissions` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `calendarSettings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `weatherSettings` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `tracking` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `creatorId` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `fk_campaign_creator` (`creatorId`),
  CONSTRAINT `fk_campaign_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Categories` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `order` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Rarities` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `color` varchar(255) DEFAULT NULL,
  `order` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Recipes` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `secretDescription` text DEFAULT NULL,
  `rarityId` varchar(255) DEFAULT NULL,
  `image` longtext DEFAULT NULL,
  `value` varchar(255) DEFAULT NULL,
  `aliases` varchar(255) DEFAULT NULL,
  `isFood` tinyint(1) DEFAULT 0,
  `isBackpack` tinyint(1) DEFAULT 0,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  PRIMARY KEY (`id`),
  KEY `rarityId` (`rarityId`),
  CONSTRAINT `Recipes_ibfk_1` FOREIGN KEY (`rarityId`) REFERENCES `Rarities` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `RecipeCategories` (
  `recipeId` varchar(255) NOT NULL,
  `categoryId` varchar(255) NOT NULL,
  PRIMARY KEY (`recipeId`,`categoryId`),
  KEY `categoryId` (`categoryId`),
  CONSTRAINT `RecipeCategories_ibfk_1` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `RecipeCategories_ibfk_2` FOREIGN KEY (`categoryId`) REFERENCES `Categories` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `RecipeComponents` (
  `parentRecipeId` varchar(255) NOT NULL,
  `componentRecipeId` varchar(255) NOT NULL,
  `quantity` varchar(255) NOT NULL,
  PRIMARY KEY (`parentRecipeId`,`componentRecipeId`),
  KEY `componentRecipeId` (`componentRecipeId`),
  CONSTRAINT `RecipeComponents_ibfk_1` FOREIGN KEY (`parentRecipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `RecipeComponents_ibfk_2` FOREIGN KEY (`componentRecipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `DamageTypes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `name` varchar(50) NOT NULL,
  `category` enum('magical','physical','special') DEFAULT 'magical',
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

INSERT IGNORE INTO `DamageTypes` (`name`, `category`) VALUES
  ('Acid', 'magical'), ('Cold', 'magical'), ('Fire', 'magical'), ('Force', 'magical'),
  ('Lightning', 'magical'), ('Necrotic', 'magical'), ('Poison', 'magical'), ('Psychic', 'magical'),
  ('Radiant', 'magical'), ('Thunder', 'magical'),
  ('Bludgeoning', 'physical'), ('Slashing', 'physical'), ('Piercing', 'physical');

CREATE TABLE IF NOT EXISTS `Monsters` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `image` longtext DEFAULT NULL,
  `behavior` enum('aggressive','neutral','friendly') DEFAULT NULL,
  `hitPoints` int(11) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `resistances` text DEFAULT NULL,
  `immunities` text DEFAULT NULL,
  `vulnerabilities` text DEFAULT NULL,
  `location` varchar(255) DEFAULT NULL,
  `isNPC` tinyint(1) DEFAULT 0,
  `creatorId` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `campaignId` (`campaignId`),
  KEY `fk_monster_creator` (`creatorId`),
  CONSTRAINT `Monsters_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_monster_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Notes` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `title` varchar(255) NOT NULL,
  `content` text DEFAULT NULL,
  `image` longtext DEFAULT NULL,
  `location` varchar(255) DEFAULT NULL,
  `tags` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `creatorId` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `campaignId` (`campaignId`),
  KEY `fk_note_creator` (`creatorId`),
  CONSTRAINT `Notes_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_note_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `InventoryItems` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `recipeId` varchar(255) DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `quantity` int(11) DEFAULT NULL,
  `value` varchar(255) DEFAULT NULL,
  `isCustom` tinyint(1) DEFAULT NULL,
  `inventoryName` varchar(255) DEFAULT NULL,
  `slotNumber` int(11) DEFAULT NULL,
  `isLocked` tinyint(1) DEFAULT 1,
  `isTemporary` tinyint(1) DEFAULT 0,
  `isCurrentBackpack` tinyint(1) DEFAULT 0,
  `customMetadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`customMetadata`)),
  `userId` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `campaignId` (`campaignId`),
  KEY `recipeId` (`recipeId`),
  KEY `fk_item_creator` (`userId`),
  CONSTRAINT `InventoryItems_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `InventoryItems_ibfk_2` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_item_creator` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `QuestBoards` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `cityName` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `campaignId` (`campaignId`),
  CONSTRAINT `QuestBoards_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Quests` (
  `id` varchar(255) NOT NULL,
  `questBoardId` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `type` enum('guild','personal','main','other') DEFAULT 'guild',
  `reward` varchar(150) DEFAULT NULL,
  `status` enum('accepted','done','declined','none') DEFAULT 'none',
  PRIMARY KEY (`id`),
  KEY `questBoardId` (`questBoardId`),
  CONSTRAINT `Quests_ibfk_1` FOREIGN KEY (`questBoardId`) REFERENCES `QuestBoards` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Sessions` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `number` int(11) DEFAULT NULL,
  `name` varchar(50) DEFAULT NULL,
  `date` date NOT NULL,
  PRIMARY KEY (`id`),
  KEY `campaignId` (`campaignId`),
  CONSTRAINT `Sessions_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `SessionNotes` (
  `id` varchar(255) NOT NULL,
  `sessionId` varchar(255) NOT NULL,
  `note` mediumtext DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sessionId` (`sessionId`),
  CONSTRAINT `SessionNotes_ibfk_1` FOREIGN KEY (`sessionId`) REFERENCES `Sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Logs` (
  `id` varchar(255) NOT NULL,
  `sessionId` varchar(255) DEFAULT NULL,
  `time` datetime NOT NULL,
  `logLevel` enum('Information','Warning','Error','Critical','None') DEFAULT 'None',
  `message` text DEFAULT NULL,
  `campaignId` varchar(255) NOT NULL DEFAULT 'legacy',
  `creatorId` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `time` (`time`),
  KEY `sessionId` (`sessionId`),
  KEY `idx_logs_campaignId` (`campaignId`),
  KEY `fk_log_creator` (`creatorId`),
  CONSTRAINT `Logs_ibfk_1` FOREIGN KEY (`sessionId`) REFERENCES `Sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_log_creator` FOREIGN KEY (`creatorId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
