-- 3D-Würfel (Backend 2.27.0): Aufzeichnung der Würfel-Animation (`@robinkirch/dice-box`, encodeRecording) je Wurf.
-- Der Würfelnde lädt sie hoch, alle anderen spielen denselben Wurf ab.
ALTER TABLE Rolls ADD COLUMN IF NOT EXISTS `animation` LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
