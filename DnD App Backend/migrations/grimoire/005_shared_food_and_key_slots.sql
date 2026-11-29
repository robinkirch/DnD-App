-- Essen und Schlüssel im Hauptinventar eines Spielers teilen sich je einen Slot
-- (siehe normalizeBags in src/services/inventory.ts). Bestehende Daten einmalig zusammenführen:
-- alle Essens-Items (bzw. Schlüssel) eines Spielers auf den kleinsten Slot ihrer Art.
-- Erkennung wie im Code: Rezept-Flag isFood bzw. isFood/isKey in Rezept- oder Item-Metadaten; Essen hat Vorrang.

UPDATE InventoryItems i
JOIN (
    SELECT x.campaignId, x.userId, MIN(x.slotNumber) AS slot
    FROM InventoryItems x
    LEFT JOIN Recipes r ON r.id = x.recipeId
    WHERE x.inventoryName IS NULL AND x.isCurrentBackpack = 0 AND x.slotNumber >= 0
      AND (COALESCE(r.isFood, 0) = 1
           OR JSON_VALUE(r.metadata, '$.isFood') IN ('true', '1')
           OR JSON_VALUE(x.customMetadata, '$.isFood') IN ('true', '1'))
    GROUP BY x.campaignId, x.userId
) bag ON bag.campaignId = i.campaignId AND bag.userId = i.userId
LEFT JOIN Recipes r2 ON r2.id = i.recipeId
SET i.slotNumber = bag.slot, i.isTemporary = 0
WHERE i.inventoryName IS NULL AND i.isCurrentBackpack = 0 AND i.slotNumber >= 0
  AND (COALESCE(r2.isFood, 0) = 1
       OR JSON_VALUE(r2.metadata, '$.isFood') IN ('true', '1')
       OR JSON_VALUE(i.customMetadata, '$.isFood') IN ('true', '1'));

UPDATE InventoryItems i
JOIN (
    SELECT x.campaignId, x.userId, MIN(x.slotNumber) AS slot
    FROM InventoryItems x
    LEFT JOIN Recipes r ON r.id = x.recipeId
    WHERE x.inventoryName IS NULL AND x.isCurrentBackpack = 0 AND x.slotNumber >= 0
      AND NOT (COALESCE(r.isFood, 0) = 1
               OR COALESCE(JSON_VALUE(r.metadata, '$.isFood') IN ('true', '1'), 0)
               OR COALESCE(JSON_VALUE(x.customMetadata, '$.isFood') IN ('true', '1'), 0))
      AND (JSON_VALUE(r.metadata, '$.isKey') IN ('true', '1')
           OR JSON_VALUE(x.customMetadata, '$.isKey') IN ('true', '1'))
    GROUP BY x.campaignId, x.userId
) bag ON bag.campaignId = i.campaignId AND bag.userId = i.userId
LEFT JOIN Recipes r2 ON r2.id = i.recipeId
SET i.slotNumber = bag.slot, i.isTemporary = 0
WHERE i.inventoryName IS NULL AND i.isCurrentBackpack = 0 AND i.slotNumber >= 0
  AND NOT (COALESCE(r2.isFood, 0) = 1
           OR COALESCE(JSON_VALUE(r2.metadata, '$.isFood') IN ('true', '1'), 0)
           OR COALESCE(JSON_VALUE(i.customMetadata, '$.isFood') IN ('true', '1'), 0))
  AND (JSON_VALUE(r2.metadata, '$.isKey') IN ('true', '1')
       OR JSON_VALUE(i.customMetadata, '$.isKey') IN ('true', '1'));
