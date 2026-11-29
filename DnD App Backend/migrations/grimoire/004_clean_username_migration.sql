-- Prüf-Script: Stoppt die Ausführung, wenn 'legacy' gefunden wird
SELECT 
    CASE 
        WHEN COUNT(*) > 0 THEN 
            CAST(CONCAT('ERROR: Es gibt noch ', COUNT(*), ' Entries with campaignId = "legacy" in the logs. Please clean these up!') AS SIGNED)
        ELSE 0 
    END 
FROM `Logs` 
WHERE campaignId = 'legacy';

-- Campaigns
ALTER TABLE Campaigns DROP COLUMN creatorUsername;
ALTER TABLE Campaigns MODIFY creatorId VARCHAR(255) NOT NULL;
ALTER TABLE Campaigns ADD CONSTRAINT fk_campaign_creator FOREIGN KEY (creatorId) REFERENCES Users(id) ON DELETE CASCADE;

-- Monsters
ALTER TABLE Monsters DROP COLUMN creatorUsername;
-- ALTER TABLE Monsters DROP COLUMN campaignId; -- For easier Access
ALTER TABLE Monsters MODIFY creatorId VARCHAR(255) NOT NULL;
ALTER TABLE Monsters ADD CONSTRAINT fk_monster_creator FOREIGN KEY (creatorId) REFERENCES Users(id) ON DELETE CASCADE;

-- Notes
ALTER TABLE Notes DROP COLUMN creatorUsername;
-- ALTER TABLE Notes DROP COLUMN campaignId; -- For easier Access
ALTER TABLE Notes MODIFY creatorId VARCHAR(255) NOT NULL;
ALTER TABLE Notes ADD CONSTRAINT fk_note_creator FOREIGN KEY (creatorId) REFERENCES Users(id) ON DELETE CASCADE;

-- InventoryItems
ALTER TABLE InventoryItems DROP COLUMN username;
-- ALTER TABLE InventoryItems DROP COLUMN campaignId; -- For easier Access
ALTER TABLE InventoryItems MODIFY userId VARCHAR(255) NOT NULL;
ALTER TABLE InventoryItems ADD CONSTRAINT fk_item_creator FOREIGN KEY (userId) REFERENCES Users(id) ON DELETE CASCADE;

-- Logs
ALTER TABLE `Logs` DROP COLUMN userName;
-- ALTER TABLE Logs DROP COLUMN campaignId; -- For easier Access
ALTER TABLE `Logs` MODIFY creatorId VARCHAR(255) NOT NULL;
ALTER TABLE `Logs` ADD CONSTRAINT fk_log_creator FOREIGN KEY (creatorId) REFERENCES Users(id) ON DELETE CASCADE;