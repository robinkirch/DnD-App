-- Einladungslinks (Backend 3.0.0): höchstens ein aktiver Link je Kampagne, mehrfach nutzbar bis expiresAt (ms seit 1970).
-- Das Token steht im Klartext, damit der DM den Link später erneut kopieren kann; es erlaubt nur den Beitritt zur Kampagne.
CREATE TABLE IF NOT EXISTS `CampaignInvites` (
  `campaignId` varchar(255) NOT NULL,
  `token` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expiresAt` BIGINT NOT NULL,
  PRIMARY KEY (`campaignId`),
  UNIQUE KEY `uq_campaign_invites_token` (`token`),
  CONSTRAINT `CampaignInvites_campaign_fk` FOREIGN KEY (`campaignId`) REFERENCES `Campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
