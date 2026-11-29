UPDATE InventoryItems
SET id = CONCAT(id, '-', campaignId)
WHERE id LIKE '-9998-%' 
  AND id NOT LIKE CONCAT('%-', campaignId);