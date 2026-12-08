-- Das „+“ im Essens- und Schlüsselbeutel schickte die Platznummer 99999. Ohne Platzgrenze blieben Items dort liegen,
-- und der Browser des DM zeichnete 100.000 Felder (Absturz). Solche Items auf die ersten freien Plätze holen:
-- Essen und Schlüssel bleiben je auf einem gemeinsamen Platz (siehe normalizeBags), alles andere bekommt einen eigenen.

UPDATE InventoryItems i
JOIN (
    SELECT x.id, x.campaignId, x.userId,
           DENSE_RANK() OVER (PARTITION BY x.campaignId, x.userId ORDER BY
               CASE WHEN COALESCE(r.isFood, 0) = 1
                         OR COALESCE(JSON_VALUE(r.metadata, '$.isFood') IN ('true', '1'), 0)
                         OR COALESCE(JSON_VALUE(x.customMetadata, '$.isFood') IN ('true', '1'), 0) THEN ' food'
                    WHEN COALESCE(JSON_VALUE(r.metadata, '$.isKey') IN ('true', '1'), 0)
                         OR COALESCE(JSON_VALUE(x.customMetadata, '$.isKey') IN ('true', '1'), 0) THEN ' key'
                    ELSE x.id END) AS n
    FROM InventoryItems x
    LEFT JOIN Recipes r ON r.id = x.recipeId
    WHERE x.inventoryName IS NULL AND x.isCurrentBackpack = 0 AND x.slotNumber >= 1000
) far ON far.id = i.id
JOIN (
    SELECT u.campaignId, u.userId, s.slot, ROW_NUMBER() OVER (PARTITION BY u.campaignId, u.userId ORDER BY s.slot) AS n
    FROM (SELECT DISTINCT campaignId, userId FROM InventoryItems
          WHERE inventoryName IS NULL AND isCurrentBackpack = 0 AND slotNumber >= 1000) u
    CROSS JOIN (
        SELECT a.d + b.d * 10 + c.d * 100 AS slot
        FROM (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a
        CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
        CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c
    ) s
    LEFT JOIN InventoryItems o ON o.campaignId = u.campaignId AND o.userId = u.userId AND o.inventoryName IS NULL
        AND o.isCurrentBackpack = 0 AND o.slotNumber = s.slot
    WHERE o.id IS NULL
) free ON free.campaignId = far.campaignId AND free.userId = far.userId AND free.n = far.n
SET i.slotNumber = free.slot;
