-- Bilder liegen als Dateien unter UPLOAD_DIR; die Datenbank speichert nur den Schlüssel.
-- Die alten Base64-Spalten bleiben vorerst erhalten (Rückfallebene) und werden später entfernt.
-- Das Kampagnenbild steht künftig nur noch in der Main-DB (Campaigns.imageKey).
ALTER TABLE Recipes ADD COLUMN IF NOT EXISTS imageKey VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Monsters ADD COLUMN IF NOT EXISTS imageKey VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Notes ADD COLUMN IF NOT EXISTS imageKey VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Users ADD COLUMN IF NOT EXISTS characterImageKey VARCHAR(255) NULL DEFAULT NULL;
