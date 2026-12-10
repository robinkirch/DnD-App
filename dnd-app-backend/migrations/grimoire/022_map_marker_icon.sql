-- Eigene Symbole auf Karten (Backend 3.12.0): Schlüssel des Symbols bei Markierungsart `icon`.
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `icon` VARCHAR(64) NULL DEFAULT NULL;
