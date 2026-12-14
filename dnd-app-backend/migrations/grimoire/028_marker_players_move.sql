-- Markierungen für Spieler freigeben (Backend 3.32.0): 1 = jeder Spieler darf sie verschieben (Spielerfiguren sind immer frei).
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `playersMove` TINYINT(1) NOT NULL DEFAULT 0;
