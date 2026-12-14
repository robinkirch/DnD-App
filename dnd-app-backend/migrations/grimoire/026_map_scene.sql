-- Karteneditor (Backend 3.29.0): Maßstab, Raster und Wände je Karte als JSON (MapScene aus @tavern/shared), NULL = leer.
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS `scene` LONGTEXT NULL DEFAULT NULL;
