-- Karten in Originalgröße: Maße und Stufen der Kacheln als JSON ({ width, height, size, levels, bytes, originalBytes }).
-- NULL = noch keine Kacheln (entstehen im Hintergrund, auch für ältere Karten). Die Dateien liegen neben dem Kartenbild in UPLOAD_DIR.
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS tiles TEXT NULL DEFAULT NULL;
