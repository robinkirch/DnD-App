-- Eingefrorene Sicht einer Spielerfigur (Backend 3.37.0): zu schnell gezogen und außerhalb der Sicht losgelassen →
-- die Sicht bleibt an dieser Lage (Kartenkoordinaten 0–1, Blickrichtung in Grad), bis die Figur wieder normal gezogen wird.
-- NULL = Sicht an der echten Lage.
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `sightX` DOUBLE NULL;
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `sightY` DOUBLE NULL;
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `sightFacing` DOUBLE NULL;
