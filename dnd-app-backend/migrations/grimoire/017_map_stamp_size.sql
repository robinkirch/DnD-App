-- Stempelgröße je Karte (Backend 3.3.0): Anteil der Kartenbreite, NULL = feste Größe am Bildschirm (wie bisher).
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS `stampSize` DOUBLE NULL DEFAULT NULL;
