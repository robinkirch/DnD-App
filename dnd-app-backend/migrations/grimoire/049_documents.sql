-- Dokumente der Spieler (Backend 3.80.0): gemeinsame Dokumente (alle schreiben gleichzeitig) und je Spieler eine private Notiz.
-- `state` = Yjs-Stand des Lexical-Editors. `generation` steigt, wenn ein alter Stand zurückgeholt wird (Browser laden dann neu).
-- `ownerId` nur bei `kind = 'private'`. Versionen: die letzten 3 Tage mit Versionen (Regel in @tavern/shared → documents.ts).
CREATE TABLE IF NOT EXISTS `Documents` (
  `id` varchar(255) NOT NULL,
  `campaignId` varchar(255) NOT NULL,
  `kind` varchar(16) NOT NULL DEFAULT 'shared',
  `ownerId` varchar(255) NULL DEFAULT NULL,
  `title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `dmVisible` TINYINT(1) NOT NULL DEFAULT 1,
  `state` LONGBLOB NULL DEFAULT NULL,
  `generation` INT NOT NULL DEFAULT 0,
  `createdBy` varchar(255) NULL DEFAULT NULL,
  `createdAt` BIGINT NOT NULL,
  `updatedBy` varchar(255) NULL DEFAULT NULL,
  `updatedAt` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_documents_campaign` (`campaignId`, `kind`),
  UNIQUE KEY `uq_documents_private` (`campaignId`, `kind`, `ownerId`),
  CONSTRAINT `fk_documents_owner` FOREIGN KEY (`ownerId`) REFERENCES `Users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_documents_created` FOREIGN KEY (`createdBy`) REFERENCES `Users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_documents_updated` FOREIGN KEY (`updatedBy`) REFERENCES `Users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `DocumentVersions` (
  `id` varchar(255) NOT NULL,
  `documentId` varchar(255) NOT NULL,
  `createdAt` BIGINT NOT NULL,
  `state` LONGBLOB NOT NULL,
  -- Grimoire-Users.id derer, die seit der vorigen Version geschrieben haben (JSON-Liste)
  `authors` TEXT NOT NULL,
  `beforeRestore` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_document_versions_doc` (`documentId`, `createdAt`),
  CONSTRAINT `fk_document_versions_doc` FOREIGN KEY (`documentId`) REFERENCES `Documents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
