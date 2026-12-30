-- Verborgene Questbretter und Aufträge (Backend 3.77.0): nur der DM sieht sie, Spieler weder am Brett
-- noch auf Karten oder im Protokoll. Bestehende bleiben sichtbar.
ALTER TABLE `QuestBoards` ADD COLUMN IF NOT EXISTS `hidden` TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE `Quests` ADD COLUMN IF NOT EXISTS `hidden` TINYINT(1) NOT NULL DEFAULT 0;
