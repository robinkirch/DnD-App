-- Charakterbild je Spieler und Kampagne (wie characterName). Data-URI (WebP, verkleinert), ausgeliefert über
-- den signierten Bild-Endpunkt (Art "character").
ALTER TABLE Users ADD COLUMN IF NOT EXISTS characterImage LONGTEXT NULL DEFAULT NULL;
