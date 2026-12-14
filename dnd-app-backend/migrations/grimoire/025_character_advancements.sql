-- Schnappschüsse vor jedem Aufstieg (Backend 3.26.0): „Letzten Aufstieg rückgängig“.
-- dataBefore = Charakterdaten vor dem Aufstieg, rolls = gezogene Würfel (erneuter Aufstieg auf dieselbe Stufe nutzt sie wieder),
-- undoneAt gesetzt = rückgängig gemacht (Zeile bleibt nur für die Würfel, bis die Stufe erneut erreicht ist).
CREATE TABLE IF NOT EXISTS `CharacterAdvancements` (
  `id` varchar(64) NOT NULL,
  `userId` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `track` varchar(64) NOT NULL,
  `fromLevel` INT NOT NULL,
  `toLevel` INT NOT NULL,
  `dataBefore` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `templateVersion` INT NULL DEFAULT NULL,
  `rolls` TEXT NULL DEFAULT NULL,
  `createdBy` varchar(255) NULL DEFAULT NULL,
  `createdAt` BIGINT NOT NULL,
  `updatedAfter` BIGINT NOT NULL,
  `undoneAt` BIGINT NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_char_adv_user` (`userId`, `undoneAt`, `createdAt`),
  CONSTRAINT `fk_char_adv_user` FOREIGN KEY (`userId`) REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
