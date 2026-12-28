-- Beutel im Hauptinventar eines Spielers (Backend 3.60.0)
-- InventoryItems.bagId: Beutel des Items (NULL = noch nicht einsortiert; der Server sortiert beim ersten Lesen ein)
-- Users.bagNames: eigene Namen der Beutel je Spieler (JSON { bagId: Name })
ALTER TABLE InventoryItems ADD COLUMN IF NOT EXISTS bagId VARCHAR(40) NULL DEFAULT NULL;
ALTER TABLE Users ADD COLUMN IF NOT EXISTS bagNames TEXT NULL DEFAULT NULL;
