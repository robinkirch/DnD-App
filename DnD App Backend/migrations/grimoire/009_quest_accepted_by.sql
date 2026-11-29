-- Wer eine Quest angenommen hat (Users.id der Kampagne). Wird beim Statuswechsel vom Backend gesetzt:
-- angenommen → aktueller User, offen/abgelehnt → NULL, erledigt → bleibt.
ALTER TABLE Quests ADD COLUMN IF NOT EXISTS acceptedBy varchar(255) NULL DEFAULT NULL;
SET @fk := (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'Quests' AND CONSTRAINT_NAME = 'fk_quests_accepted_by');
SET @sql := IF(@fk = 0,
    'ALTER TABLE Quests ADD CONSTRAINT fk_quests_accepted_by FOREIGN KEY (acceptedBy) REFERENCES Users (id) ON DELETE SET NULL',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
