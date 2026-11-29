-- Rechte der Spieler je Kampagne als Tabellen statt JSON (Campaigns.userPermissions).
-- Schlüssel ist Users.id (ein Eintrag je Spieler und Kampagne) → Username-Änderungen betreffen die Rechte nicht,
-- gelöschte Spieler, Kategorien und Rezepte nehmen ihre Rechte per Kaskade mit.
-- Die vorhandenen JSON-Rechte überträgt services/permissionMigration.ts einmalig (Spalte bleibt vorerst erhalten).

CREATE TABLE IF NOT EXISTS `PlayerPermissions` (
  `userId` varchar(255) NOT NULL,
  `canEditTracking` tinyint(1) NOT NULL DEFAULT 0,
  `canEditBestiary` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`userId`),
  CONSTRAINT `fk_player_permissions_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `PlayerCategoryPermissions` (
  `userId` varchar(255) NOT NULL,
  `categoryId` varchar(255) NOT NULL,
  `level` enum('full','partial','none') NOT NULL,
  PRIMARY KEY (`userId`,`categoryId`),
  KEY `idx_player_category_permissions_category` (`categoryId`),
  CONSTRAINT `fk_player_category_permissions_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_player_category_permissions_category` FOREIGN KEY (`categoryId`) REFERENCES `Categories` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `PlayerRecipePermissions` (
  `userId` varchar(255) NOT NULL,
  `recipeId` varchar(255) NOT NULL,
  `level` enum('full','partial','none') NOT NULL,
  PRIMARY KEY (`userId`,`recipeId`),
  KEY `idx_player_recipe_permissions_recipe` (`recipeId`),
  CONSTRAINT `fk_player_recipe_permissions_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_player_recipe_permissions_recipe` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
