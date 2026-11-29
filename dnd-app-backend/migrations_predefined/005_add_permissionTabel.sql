CREATE TABLE UserPermissions (
    id VARCHAR(255) PRIMARY KEY,
    userId VARCHAR(255) NOT NULL,
    campaignId VARCHAR(255) NOT NULL, -- for simple direct access
    permissionKey VARCHAR(255) NOT NULL, -- can be an rule, categoryId or a recipe id
    canEdit BOOLEAN DEFAULT 0,
    permissionValue ENUM('full', 'partial', 'none') DEFAULT 'none',
    UNIQUE (userId, campaignId, permissionKey),
    FOREIGN KEY (userId) REFERENCES Users(id) ON DELETE CASCADE,
    FOREIGN KEY (campaignId) REFERENCES Campaigns(id) ON DELETE CASCADE
);

-- create full access for dms