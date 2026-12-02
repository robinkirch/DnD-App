-- Reiter der Kampagnenseite für Spieler aus-/einblenden (Backend 2.25.0): JSON `TabSettings` aus @tavern/shared.
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS tabSettings LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL;
