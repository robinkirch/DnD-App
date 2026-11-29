CREATE TABLE IF NOT EXISTS Users (
    id VARCHAR(255) PRIMARY KEY,
    campaignId VARCHAR(255) NOT NULL,
    username VARCHAR(255) NOT NULL,
    characterName VARCHAR(255) DEFAULT NULL,
    isDM BOOLEAN DEFAULT 0,
    UNIQUE (campaignId, username)
);

INSERT INTO Users (id, campaignId, username, characterName, isDM)
SELECT 
    UUID(),
    id,
    creatorUsername, 
    NULL,
    1
FROM Campaigns;

-- Campaigns
ALTER TABLE Campaigns ADD COLUMN creatorId VARCHAR(255);
UPDATE Campaigns c
SET c.creatorId = (
    SELECT u.id 
    FROM Users u 
    WHERE u.campaignId = c.id AND u.username = c.creatorUsername
);

-- Monsters
INSERT IGNORE INTO Users (id, campaignId, username, isDM)
SELECT UUID(), campaignId, creatorUsername, 0
FROM Monsters;

ALTER TABLE Monsters ADD COLUMN creatorId VARCHAR(255);
UPDATE Monsters m
SET m.creatorId = (
    SELECT u.id 
    FROM Users u 
    WHERE u.campaignId = m.campaignId AND u.username = m.creatorUsername
);

-- Notes
INSERT IGNORE INTO Users (id, campaignId, username, isDM)
SELECT UUID(), campaignId, creatorUsername, 0
FROM Notes;

ALTER TABLE Notes ADD COLUMN creatorId VARCHAR(255);
UPDATE Notes n
SET n.creatorId = (
    SELECT u.id 
    FROM Users u 
    WHERE u.campaignId = n.campaignId AND u.username = n.creatorUsername
);

-- InventoryItems
INSERT IGNORE INTO Users (id, campaignId, username, isDM)
SELECT UUID(), campaignId, username, 0
FROM InventoryItems;

ALTER TABLE InventoryItems ADD COLUMN userId VARCHAR(255);
UPDATE InventoryItems i
SET i.userId = (
    SELECT u.id 
    FROM Users u 
    WHERE u.campaignId = i.campaignId AND u.username = i.username
);

-- Logs
INSERT IGNORE INTO Users (id, campaignId, username, isDM)
SELECT UUID(), campaignId, userName, 0
FROM Logs;

ALTER TABLE Logs ADD COLUMN creatorId VARCHAR(255);
UPDATE Logs l
SET l.creatorId = (
    SELECT u.id 
    FROM Users u 
    WHERE u.campaignId = l.campaignId AND u.username = l.userName AND l.campaignId != "legacy"
);