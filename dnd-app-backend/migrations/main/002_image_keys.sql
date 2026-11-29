-- Bilder liegen als Dateien unter UPLOAD_DIR; die Datenbank speichert nur den Schlüssel.
-- Die alten Base64-Spalten (avatar, image) bleiben vorerst erhalten (Rückfallebene) und werden später entfernt.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS avatarKey VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Campaigns ADD COLUMN IF NOT EXISTS imageKey VARCHAR(255) NULL DEFAULT NULL;
