-- Design der Kampagnenseiten je Spieler und Kampagne (Backend 3.9.0), NULL = Taverne.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS `design` VARCHAR(20) NULL DEFAULT NULL;
