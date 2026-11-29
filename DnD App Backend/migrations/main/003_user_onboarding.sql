-- Einführung je Account: gesehene Touren und zuletzt gelesene Changelog-Version (JSON).
-- Format: {"completedTours": ["dashboard", ...], "lastSeenChangelog": "1.1.0"}
ALTER TABLE Users ADD COLUMN IF NOT EXISTS onboarding LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL;
