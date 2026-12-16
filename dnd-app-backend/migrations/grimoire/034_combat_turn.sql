-- Kampf (Backend 3.40.0): was im laufenden Zug verbraucht ist. `moved` = gezogener Weg in Metern, `spent` = Schlüssel der genutzten Aktionen (JSON).
ALTER TABLE CombatParticipants ADD COLUMN IF NOT EXISTS moved DOUBLE NOT NULL DEFAULT 0;
ALTER TABLE CombatParticipants ADD COLUMN IF NOT EXISTS spent LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL;
