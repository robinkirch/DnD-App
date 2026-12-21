-- Licht, Dunkelsicht und Spähen auf Karten (Backend 3.57.0). Umgebungslicht und Lichtquellen stehen in `Maps.scene`.
-- `light` = getragenes Licht (Schlüssel aus `LIGHT_KINDS`), `darkvision` = Dunkelsicht vom DM überschrieben (Meter, 0 = keine),
-- `peekWall` = Fenster/Halbwand, an der die Figur gerade späht (endet mit jeder Bewegung).
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `light` VARCHAR(20) NULL DEFAULT NULL;
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `darkvision` DOUBLE NULL DEFAULT NULL;
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `peekWall` VARCHAR(32) NULL DEFAULT NULL;
