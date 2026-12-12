-- Selbst gewählte Würfelfarbe je Spieler und Kampagne (Backend 3.21.0), NULL = automatisch aus dem Username.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS `diceColor` VARCHAR(7) NULL DEFAULT NULL;
