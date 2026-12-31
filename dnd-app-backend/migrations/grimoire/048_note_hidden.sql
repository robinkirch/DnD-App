-- Verborgene Notizen (Backend 3.79.0): nur der DM sieht sie, Spieler weder in der Liste noch am Kartentisch,
-- auf Karten oder im Protokoll. Bestehende bleiben sichtbar.
ALTER TABLE `Notes` ADD COLUMN IF NOT EXISTS `hidden` TINYINT(1) NOT NULL DEFAULT 0;
