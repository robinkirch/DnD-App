-- Kartensicht sperren: Spieler sehen die Karte weiter in der Liste, können sie aber nicht öffnen, bis der DM sie wieder freigibt.
ALTER TABLE Maps ADD COLUMN IF NOT EXISTS locked TINYINT(1) NOT NULL DEFAULT 0;
