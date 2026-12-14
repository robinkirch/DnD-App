-- Automatische Sicht und Flächen auf Karten (Backend 3.33.0)
-- Nebel bekommt zwei weitere Ebenen: erkundet (Karte sichtbar, Markierungen nicht) und gesperrt (bleibt Nebel, auch in Sicht).
ALTER TABLE MapFog ADD COLUMN IF NOT EXISTS `explored` LONGTEXT NULL;
ALTER TABLE MapFog ADD COLUMN IF NOT EXISTS `locked` LONGTEXT NULL;
-- Einstellungen der automatischen Sicht je Karte (JSON: enabled, separated)
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS `vision` TEXT NULL;
-- Blickrichtung einer Spielerfigur in Grad (NULL = Standard)
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `facing` DOUBLE NULL;
-- Flächen (Kegel, Kreis, Dreieck, Linie) statt Freihand
ALTER TABLE MapStrokes ADD COLUMN IF NOT EXISTS `shape` VARCHAR(16) NULL;
ALTER TABLE MapStrokes ADD COLUMN IF NOT EXISTS `breadth` DOUBLE NULL;
