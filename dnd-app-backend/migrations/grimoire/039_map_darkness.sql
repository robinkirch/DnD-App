-- Licht neu (Backend 3.58.0): dunkle Bereiche als eigene Ebene des Nebels (`MapFog.dark`, PNG wie die übrigen Ebenen), getragenes Licht
-- an Figuren entfällt, dafür der Schalter des DM „sieht im Dunkeln normal“ (`seesDark`). Lichtquellen stehen weiter in `Maps.scene`.
ALTER TABLE MapFog ADD COLUMN IF NOT EXISTS `dark` LONGTEXT NULL;
ALTER TABLE MapMarkers DROP COLUMN IF EXISTS `light`;
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `seesDark` TINYINT(1) NOT NULL DEFAULT 0;
