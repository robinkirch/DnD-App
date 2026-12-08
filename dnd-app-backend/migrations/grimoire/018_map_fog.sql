-- Kriegsnebel je Karte (Backend 3.4.0). Maske als PNG (Base64), Version steigt mit jeder Änderung.
-- renderedKey = Kartenbild mit eingerechnetem Nebel für Spieler, gültig für renderedFor ("<version>:<imageKey>").
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS `fog` tinyint(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS `MapFog` (
  `mapId` varchar(255) NOT NULL,
  `mask` MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `renderedKey` varchar(255) NULL DEFAULT NULL,
  `renderedFor` varchar(300) NULL DEFAULT NULL,
  PRIMARY KEY (`mapId`),
  CONSTRAINT `fk_map_fog_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
