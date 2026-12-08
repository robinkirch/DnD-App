-- Aussehen des Kriegsnebels für Spieler je Karte (Backend 3.6.0): JSON (FogStyle aus @tavern/shared), NULL = Standard (grau, zieht nach rechts).
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS `fogStyle` varchar(500) NULL DEFAULT NULL;
