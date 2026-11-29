-- @covers-up-to: 000
-- Basis-Schema der Main-DB (Stand Live-DB 2026-11-12, MariaDB 10.6).
-- Bestehende DBs: alle Statements sind No-Ops (IF NOT EXISTS). Neue DBs: legt das Schema an.
-- Zeichensatz bewusst wie live (utf8mb3), damit spätere Fremdschlüssel in allen Umgebungen passen.

CREATE TABLE IF NOT EXISTS `Users` (
  `username` varchar(255) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `role` enum('player','dm') NOT NULL,
  `avatar` longtext DEFAULT NULL,
  PRIMARY KEY (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Grimoires` (
  `id` varchar(255) NOT NULL,
  `creatorUsername` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `connection_string` text NOT NULL,
  PRIMARY KEY (`id`),
  KEY `creatorUsername` (`creatorUsername`),
  CONSTRAINT `Grimoires_ibfk_1` FOREIGN KEY (`creatorUsername`) REFERENCES `Users` (`username`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `Campaigns` (
  `id` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `creatorUsername` varchar(255) NOT NULL,
  `image` text DEFAULT NULL,
  `grimoireId` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `creatorUsername` (`creatorUsername`),
  KEY `grimoireId` (`grimoireId`),
  CONSTRAINT `Campaigns_ibfk_1` FOREIGN KEY (`creatorUsername`) REFERENCES `Users` (`username`) ON DELETE CASCADE,
  CONSTRAINT `Campaigns_ibfk_2` FOREIGN KEY (`grimoireId`) REFERENCES `Grimoires` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

CREATE TABLE IF NOT EXISTS `CampaignPlayers` (
  `campaignId` varchar(255) NOT NULL,
  `username` varchar(255) NOT NULL,
  PRIMARY KEY (`campaignId`,`username`),
  KEY `username` (`username`),
  CONSTRAINT `CampaignPlayers_ibfk_1` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `CampaignPlayers_ibfk_2` FOREIGN KEY (`username`) REFERENCES `Users` (`username`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
