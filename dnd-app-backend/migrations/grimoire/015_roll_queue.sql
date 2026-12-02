-- Würfel-Ebene (Backend 2.27.0): laufende Nummer je Wurf für die Warteschlange aller Clients (`GET /rolls/feed?after=`)
-- und Startwert für die Animation (alle Clients zeigen damit denselben Wurf).
ALTER TABLE Rolls ADD COLUMN IF NOT EXISTS `seq` BIGINT NOT NULL AUTO_INCREMENT UNIQUE;
ALTER TABLE Rolls ADD COLUMN IF NOT EXISTS `seed` INT UNSIGNED NULL DEFAULT NULL;
