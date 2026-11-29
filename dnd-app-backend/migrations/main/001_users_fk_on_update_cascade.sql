-- Username-Änderungen kaskadieren.
-- Vorher: Fremdschlüssel auf Users.username ohne ON UPDATE → "UPDATE Users SET username" scheiterte,
-- sobald der User Kampagnen, Grimoires oder Mitgliedschaften hatte.
-- Wiederholbar: Constraint wird gelöscht (falls vorhanden) und neu angelegt.

ALTER TABLE `CampaignPlayers` DROP FOREIGN KEY IF EXISTS `CampaignPlayers_ibfk_2`;
ALTER TABLE `CampaignPlayers` ADD CONSTRAINT `CampaignPlayers_ibfk_2` FOREIGN KEY IF NOT EXISTS (`username`)
  REFERENCES `Users` (`username`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `Campaigns` DROP FOREIGN KEY IF EXISTS `Campaigns_ibfk_1`;
ALTER TABLE `Campaigns` ADD CONSTRAINT `Campaigns_ibfk_1` FOREIGN KEY IF NOT EXISTS (`creatorUsername`)
  REFERENCES `Users` (`username`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `Grimoires` DROP FOREIGN KEY IF EXISTS `Grimoires_ibfk_1`;
ALTER TABLE `Grimoires` ADD CONSTRAINT `Grimoires_ibfk_1` FOREIGN KEY IF NOT EXISTS (`creatorUsername`)
  REFERENCES `Users` (`username`) ON DELETE CASCADE ON UPDATE CASCADE;
