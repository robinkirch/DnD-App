-- Sichtweite einer Spielerfigur vorübergehend überschreiben (DM, in Metern; NULL = aus der Spielvorlage) und gesperrte Flächen (Backend 3.34.0)
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `sightOverride` DOUBLE NULL;
ALTER TABLE MapStrokes ADD COLUMN IF NOT EXISTS `locked` TINYINT(1) NOT NULL DEFAULT 0;
