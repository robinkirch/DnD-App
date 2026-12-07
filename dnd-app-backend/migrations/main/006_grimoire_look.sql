-- Aussehen eines Grimoires im Regal (Backend 2.28.0): Schlüssel aus GRIMOIRE_COLORS / GRIMOIRE_SYMBOLS (@tavern/shared).
-- NULL = nicht gewählt, das Frontend leitet dann eine feste Kombination aus der ID ab.
ALTER TABLE `Grimoires`
  ADD COLUMN IF NOT EXISTS `color` varchar(20) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `symbol` varchar(20) NULL DEFAULT NULL;
