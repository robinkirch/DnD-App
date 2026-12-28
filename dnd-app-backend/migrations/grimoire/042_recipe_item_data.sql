-- Systemwerte am Item statt je Vorlage (Backend 3.64.0)
-- RecipeItemData: eine Fassung je Rezept für alle Spielvorlagen. Übernommen wird die Fassung für `builtin-dnd5e`,
-- sonst die zuletzt geänderte. RecipeTemplateData bleibt als Sicherung stehen (wird nicht mehr gelesen).
CREATE TABLE IF NOT EXISTS `RecipeItemData` (
  `recipeId` varchar(255) NOT NULL,
  `data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`recipeId`),
  CONSTRAINT `fk_recipe_item_data_recipe` FOREIGN KEY (`recipeId`) REFERENCES `Recipes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

INSERT IGNORE INTO RecipeItemData (recipeId, data, updatedAt)
SELECT recipeId, data, updatedAt FROM RecipeTemplateData WHERE templateId = 'builtin-dnd5e';

INSERT IGNORE INTO RecipeItemData (recipeId, data, updatedAt)
SELECT recipeId, data, updatedAt FROM RecipeTemplateData ORDER BY updatedAt DESC;

-- Der Ausrüstungsplatz kommt jetzt aus der Zuordnung Kategorie → Platz der Vorlage. Items, die bisher einen dieser
-- Plätze trugen, bekommen die passende feinere Kategorie (wie die neuen Pakete), damit sie ausrüstbar bleiben.
CREATE TEMPORARY TABLE `_slot_categories` (`slot` varchar(64) NOT NULL, `name` varchar(255) NOT NULL);
INSERT INTO `_slot_categories` (`slot`, `name`) VALUES
  ('kopf', 'Kopfbedeckungen'), ('hals', 'Amulette'), ('umhang', 'Umhänge'), ('guertel', 'Gürtel'),
  ('haende', 'Handschuhe'), ('fuesse', 'Stiefel'), ('ring', 'Ringe');

-- Kategorie anlegen, wenn es sie mit diesem Namen noch nicht gibt (nur, wenn ein Item sie braucht)
INSERT INTO Categories (id, name, `order`)
SELECT CONCAT('slotcat-', SUBSTRING(MD5(s.name), 1, 16)), s.name,
       (SELECT COALESCE(MAX(c2.`order`), 0) FROM Categories c2) + 1
FROM `_slot_categories` s
WHERE NOT EXISTS (SELECT 1 FROM Categories c WHERE c.name = s.name)
  AND EXISTS (SELECT 1 FROM RecipeItemData d WHERE JSON_UNQUOTE(JSON_EXTRACT(d.data, '$.slot')) = s.slot);

INSERT IGNORE INTO RecipeCategories (recipeId, categoryId)
SELECT d.recipeId, (SELECT MIN(c.id) FROM Categories c WHERE c.name = s.name)
FROM RecipeItemData d
JOIN `_slot_categories` s ON s.slot = JSON_UNQUOTE(JSON_EXTRACT(d.data, '$.slot'))
WHERE (SELECT MIN(c.id) FROM Categories c WHERE c.name = s.name) IS NOT NULL;

DROP TEMPORARY TABLE `_slot_categories`;

