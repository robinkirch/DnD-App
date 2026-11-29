-- Passwort-Wiederherstellung (Backend 2.11.0).
-- recoveryMethod: 'dm' = DM einer gemeinsamen Kampagne erzeugt ein Einmal-Passwort (Standard, auch für bestehende Konten),
--                 'email' = Link per E-Mail. Accounts mit der globalen Rolle "dm" müssen 'email' nutzen.
-- email = bestätigte Adresse (nur sie wird für den Reset benutzt), pendingEmail = noch nicht bestätigt.
-- Zeitstempel als Epoch (BIGINT), unabhängig von Zeitzonen der DB und des Servers.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS recoveryMethod ENUM('dm','email') NOT NULL DEFAULT 'dm';
ALTER TABLE Users ADD COLUMN IF NOT EXISTS email VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Users ADD COLUMN IF NOT EXISTS pendingEmail VARCHAR(255) NULL DEFAULT NULL;
-- Sekunden seit 1970: Tokens, die vorher ausgestellt wurden, sind ungültig.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS passwordChangedAt BIGINT NULL DEFAULT NULL;
-- Einmal-Passwort vom DM: nur der Hash, gilt bis tempPasswordExpiresAt (ms), das normale Passwort bleibt gültig.
ALTER TABLE Users ADD COLUMN IF NOT EXISTS tempPasswordHash VARCHAR(255) NULL DEFAULT NULL;
ALTER TABLE Users ADD COLUMN IF NOT EXISTS tempPasswordExpiresAt BIGINT NULL DEFAULT NULL;
ALTER TABLE Users ADD COLUMN IF NOT EXISTS tempPasswordCreatedBy VARCHAR(255) NULL DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_users_email ON Users (email);

-- Einmal-Links (E-Mail bestätigen, Passwort zurücksetzen). Gespeichert wird nur der SHA-256-Hash des Tokens.
CREATE TABLE IF NOT EXISTS `AccountTokens` (
  `tokenHash` CHAR(64) NOT NULL,
  `username` varchar(255) NOT NULL,
  `purpose` ENUM('verify_email','reset_password') NOT NULL,
  `email` varchar(255) NULL DEFAULT NULL,
  `expiresAt` BIGINT NOT NULL,
  `createdAt` BIGINT NOT NULL,
  PRIMARY KEY (`tokenHash`),
  KEY `idx_account_tokens_user` (`username`, `purpose`),
  CONSTRAINT `AccountTokens_user_fk` FOREIGN KEY (`username`) REFERENCES `Users` (`username`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
