-- Bewegung zurücksetzen bringt die Figur zurück (Backend 3.59.0): Stelle zu Beginn des gemessenen Wegs im laufenden Zug.
ALTER TABLE CombatParticipants ADD COLUMN IF NOT EXISTS `startX` DOUBLE NULL;
ALTER TABLE CombatParticipants ADD COLUMN IF NOT EXISTS `startY` DOUBLE NULL;
