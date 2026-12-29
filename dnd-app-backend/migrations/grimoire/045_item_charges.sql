-- Ladungen an Items (Backend 3.66.0): verbrauchte Ladungen je Gegenstand im Inventar, Höchstzahl steht in den Systemwerten
ALTER TABLE InventoryItems ADD COLUMN IF NOT EXISTS chargesUsed INT NOT NULL DEFAULT 0;
