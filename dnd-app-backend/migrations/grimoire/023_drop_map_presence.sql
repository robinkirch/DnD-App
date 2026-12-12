-- Präsenz läuft seit Backend 3.20.0 über die Live-Verbindung (nur im Arbeitsspeicher, services/liveBus.ts).
-- Die Tabelle der alten Lebenszeichen (Migration 011) wird nicht mehr gebraucht.
DROP TABLE IF EXISTS MapPresence;
