ALTER TABLE Logs ADD COLUMN IF NOT EXISTS campaignId VARCHAR(255) NOT NULL DEFAULT 'legacy';

DROP INDEX IF EXISTS idx_logs_campaignId ON Logs;
CREATE INDEX idx_logs_campaignId ON Logs(campaignId);
