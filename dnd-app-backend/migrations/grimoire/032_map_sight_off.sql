-- Spielerfigur ohne Sicht (Backend 3.38.0): der DM hat sie in den Nebel gestellt → kein Sichtkegel, bis sie wieder
-- aus dem Nebel kommt (DM setzt sie auf Erkundetes/Sichtbares) oder der Spieler sie normal zieht.
ALTER TABLE MapMarkers ADD COLUMN IF NOT EXISTS `sightOff` TINYINT(1) NOT NULL DEFAULT 0;
